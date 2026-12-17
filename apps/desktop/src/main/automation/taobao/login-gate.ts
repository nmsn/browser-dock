import type { BrowserWindow } from 'electron'
import type { Account, PageAdapter } from '../../../shared/types'
import type { LoginStatus } from './login-detector'
import { isTaobaoLoginPageUrl } from './live-platform-urls'
import { ElectronPageAdapter } from '../runtime/electron-page-adapter'
import {
  closeAccountInteractiveWindow,
  getAccountInteractiveWindow,
  openAccountInteractiveWindow
} from '../../window/account-interactive-window'
import { updateAccount } from '../../store/accounts'
import logger from '../../logger'

/**
 * 登录守卫：挂在任务自己的导航之后，不额外访问淘宝
 *
 * 任务导航到 liveplatform 后，登录失效会被 302 到 login.taobao.com/havanaone/login/
 * （redirectURL 带回跳地址），或停在滑块 / 风控页。守卫在页面就绪前检查当前 URL：
 * - 不在登录页 → 直接返回，零开销
 * - 在登录页 → 任务进入 waiting-user，自动弹出同分区「账号操作窗」让用户手动登录；
   登录成功后淘宝把操作窗带回 redirectURL 指向的页面，守卫再让执行视图重新导航到
   该页（任务此时已在等待页面就绪，无需感知中间过程）
 * - 等待上限内未完成 → LOGIN_REQUIRED 失败；取消任务会中断等待并关掉自动弹出的窗口
 *
 * 页面处于过渡态（evaluate 失败）时放行，交给调用方的页面就绪等待去处理。
 */

export const LOGIN_REQUIRED = 'LOGIN_REQUIRED'

const defaultWaitTimeoutMs = Number(process.env['BROWSER_DOCK_LOGIN_WAIT_MS']) || 300_000
const pollIntervalMs = 1000

export interface LoginGuardOptions {
  account: Account
  /** 执行视图页面（离屏）：读当前 URL，登录成功后重新导航 */
  page: PageAdapter
  signal?: AbortSignal
  /** false 时只检测并回写登录态，不弹窗（巡检） */
  interactive?: boolean
  waitTimeoutMs?: number
  /** 进入 / 离开等待用户登录（调用方用于暂停任务超时计时、切换状态） */
  onWaitStart?: (message: string) => void
  onWaitEnd?: () => void
}

export type LoginGuard = (currentUrl: string) => Promise<void>

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function writeBackLoginStatus(account: Account, loginStatus: LoginStatus, loggedInNow = false): void {
  const now = new Date().toISOString()
  updateAccount(account.id, {
    loginStatus,
    lastLoginCheckAt: now,
    ...(loggedInNow ? { lastLoginAt: now } : {})
  })
}

function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason
  return reason instanceof Error ? reason : new Error('Cancelled while waiting for login')
}

/** 登录页 URL 中淘宝记录的回跳地址 */
export function redirectTargetOf(loginUrl: string): string | undefined {
  try {
    const target = new URL(loginUrl).searchParams.get('redirectURL')
    return target && /^https:\/\/liveplatform\.taobao\.com\//.test(target) ? target : undefined
  } catch {
    return undefined
  }
}

/** 操作窗是否已登录并被带回 liveplatform（非登录页、主框架加载完成） */
async function settledOnLivePlatform(window: BrowserWindow): Promise<boolean> {
  if (window.isDestroyed()) return false
  const href = window.webContents.getURL()
  if (!href || isTaobaoLoginPageUrl(href) || !/liveplatform\.taobao\.com/.test(href)) return false
  if (window.webContents.isLoadingMainFrame()) return false
  return new ElectronPageAdapter(window.webContents)
    .evaluate<boolean>('document.readyState === "complete" || document.readyState === "interactive"')
    .catch(() => false)
}

/** 等待用户在操作窗完成登录；返回操作窗最终停留的页面地址 */
async function waitForManualLogin(options: LoginGuardOptions, window: BrowserWindow): Promise<string> {
  const { account, signal } = options
  const deadline = Date.now() + (options.waitTimeoutMs ?? defaultWaitTimeoutMs)
  while (Date.now() < deadline) {
    if (signal?.aborted) throw abortError(signal)
    if (window.isDestroyed()) throw new Error(`${LOGIN_REQUIRED}: login window closed by user`)
    if (await settledOnLivePlatform(window)) {
      writeBackLoginStatus(account, 'logged-in', true)
      logger.info({ accountId: account.id }, 'Manual login completed in interactive window')
      return window.webContents.getURL()
    }
    await sleep(pollIntervalMs)
  }
  throw new Error(`${LOGIN_REQUIRED}: timed out waiting for manual login`)
}

/**
 * 检查任务当前所在页面；落在登录页时暂停等待用户登录。
 * 返回后执行视图停在原目标页（或登录页 redirectURL 指向的页面），调用方继续等待页面就绪。
 */
export async function waitForLoginIfNeeded(options: LoginGuardOptions, currentUrl: string): Promise<void> {
  const { account, page } = options
  if (!isTaobaoLoginPageUrl(currentUrl)) return
  const status: LoginStatus = 'logged-out'

  writeBackLoginStatus(account, status)
  if (options.interactive === false) {
    throw new Error(`${LOGIN_REQUIRED}: account ${account.name} is ${status}`)
  }

  options.onWaitStart?.(`Login required (${status})`)
  const resumeUrl = redirectTargetOf(currentUrl)
  const existing = getAccountInteractiveWindow(account.id)
  const window = existing ?? await openAccountInteractiveWindow(
    account,
    currentUrl || (await page.evaluate<string>('location.href').catch(() => '')) || 'https://liveplatform.taobao.com/'
  ).catch((err: unknown) => {
    throw new Error(`${LOGIN_REQUIRED}: failed to open login window: ${err instanceof Error ? err.message : String(err)}`)
  })

  let landed: string
  try {
    landed = await waitForManualLogin(options, window)
  } finally {
    options.onWaitEnd?.()
    if (!existing) closeAccountInteractiveWindow(account.id)
  }

  const target = resumeUrl ?? landed
  if (target) {
    await page.navigate(target).catch((err: unknown) => {
      logger.warn({ err, accountId: account.id }, 'Failed to return execution view after login')
    })
  }
}

export function createLoginGuard(options: LoginGuardOptions): LoginGuard {
  return async (currentUrl: string): Promise<void> => {
    await waitForLoginIfNeeded(options, currentUrl)
  }
}

/** 不做任何检查的守卫（fixture 模式 / 非淘宝页面） */
export const noopLoginGuard: LoginGuard = async () => undefined
