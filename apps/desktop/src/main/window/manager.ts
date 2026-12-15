import { app, BaseWindow, BrowserWindow, session, WebContentsView } from 'electron'
import type { Account, AccountRuntime } from '../../shared/types'
import logger from '../logger'

/**
 * 嵌入式账号窗口管理器（ADR-0001）
 * @see docs/adr/0001-embedded-electron-execution-host.md
 *
 * 每账号一个离屏渲染的 WebContentsView（挂在隐藏 BaseWindow 上）：
 * - 会话分区 persist:account-<id>（cookie 独立持久化，多淘宝账号并存）
 * - offscreen + useBackgroundThrottling:false：隐藏执行时满速渲染/定时器（ADR-0006
 *   实测：隐藏窗口 capturePage 0x0、定时器降频两个问题分别由 offscreen 与防节流解决）
 * - setWindowOpenHandler 捕获 window.open 目标 URL 并拒绝弹新窗
 *   （C32 列表页「直播详情」新开详情页的承接点）
 * - 焦点模拟：离屏视图没有真实窗口焦点，document.hasFocus() 为 false；
 *   经 webContents.debugger 发 Emulation.setFocusEmulationEnabled 修正（无任何 UI 副作用，
 *   与扩展的 chrome.debugger 不同——后者会常驻「正在调试此浏览器」横幅）
 *
 * 登录使用同分区的可见 BrowserWindow（登录窗），扫码完成后关闭；
 * 登录态落在分区会话里，离屏执行视图随即生效。
 * 登录窗与执行视图共用 ensureAccountSession() 这一条初始化路径，
 * 保证 UA / Accept-Language / 代理在两侧完全一致。
 *
 * 替代外部 Chrome 路径（chrome/manager.ts，@deprecated 过渡期保留给 c48）。
 */

interface AccountViewEntry {
  accountId: string
  /** 承载离屏视图的宿主窗口（永不显示） */
  host: BaseWindow
  view: WebContentsView
  runtime: AccountRuntime
  /** 会话初始化 + 首屏 about:blank + 焦点模拟完成；调用方导航前应 await */
  ready: Promise<void>
  /** 焦点模拟的进行中/已完成 Promise；渲染进程重建后置空以便重放 */
  focusEmulation: Promise<void> | null
  /** 最近一次 window.open 捕获的 URL（setWindowOpenHandler deny 前记录） */
  lastOpenUrl: string | null
  /** 等待 window.open URL 的等待者（C32 进详情段） */
  openUrlWaiters: Array<(url: string | null) => void>
}

const views = new Map<string, AccountViewEntry>()
const loginWindows = new Map<string, BrowserWindow>()

/**
 * 与真实 Chrome 一致的 UA（去掉 Electron/app 名称指纹，ADR-0004 风控对策）
 */
export function chromeLikeUserAgent(): string {
  const chrome = process.versions.chrome
  const platform =
    process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : process.platform === 'win32'
        ? 'Windows NT 10.0; Win64; x64'
        : 'X11; Linux x86_64'
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`
}

function partitionFor(accountId: string): string {
  return `persist:account-${accountId}`
}

/**
 * Accept-Language：跟随宿主系统语言，与 navigator.languages / Intl 保持同源
 * （不伪造语言：出口 IP 与语言不一致比不改更可疑）
 */
function acceptLanguages(): string {
  const locale = app.getLocale() || 'zh-CN'
  const base = locale.split('-')[0]
  const parts = [locale, `${base};q=0.9`]
  if (base !== 'en') parts.push('en;q=0.8')
  return parts.join(',')
}

/** 账号分区会话（登录窗与离屏执行视图共用，保证登录态互通） */
export function getAccountSession(accountId: string): Electron.Session {
  return session.fromPartition(partitionFor(accountId))
}

/**
 * 账号会话的统一初始化入口（登录窗 / 执行视图共用，幂等可重复调用）
 *
 * 必须在任何导航之前完成：UA 与代理一旦有请求发出就无法追溯修正。
 * 这里也是后续指纹画像（时区 / 语言 / 地理位置）的唯一落点。
 */
export async function ensureAccountSession(account: Account): Promise<Electron.Session> {
  const ses = getAccountSession(account.id)
  ses.setUserAgent(chromeLikeUserAgent(), acceptLanguages())
  await applyProxy(ses, account)
  return ses
}

/** 代理落地：simple 直连 fixed_servers；mihomo 需外部进程，尚未接入时显式告警并回退直连 */
async function applyProxy(ses: Electron.Session, account: Account): Promise<void> {
  const cfg = account.proxyConfig
  if (!cfg || cfg.mode === 'none') {
    await ses.setProxy({ mode: 'direct' })
    return
  }
  if (cfg.mode === 'mihomo') {
    logger.warn(
      { accountId: account.id },
      'mihomo proxy mode is not wired yet, falling back to direct connection'
    )
    await ses.setProxy({ mode: 'direct' })
    return
  }
  if (!cfg.server) {
    await ses.setProxy({ mode: 'direct' })
    return
  }
  try {
    await ses.setProxy({ mode: 'fixed_servers', proxyRules: cfg.server })
  } catch (err) {
    logger.error({ err, accountId: account.id, server: cfg.server }, 'Failed to apply proxy')
    await ses.setProxy({ mode: 'direct' })
  }
}

/**
 * 焦点模拟（离屏视图唯一缺失的渲染信号）
 *
 * 实测（Electron 43）：attach 必须在首次导航之后（之前 target 未就绪，会 target closed），
 * 但设置一次即可跨站导航持续生效；渲染进程重建后会失效，由 did-finish-load 补应用。
 * 只发 Emulation 域命令，不触碰 Runtime.enable（可被页面探测的自动化特征）。
 */
async function applyFocusEmulation(entry: AccountViewEntry): Promise<void> {
  // 复用进行中的 Promise，保证 ready 一定等到命令真正落地
  if (entry.focusEmulation) return entry.focusEmulation
  const wc = entry.view.webContents
  // webContents.close() 后 view.webContents 为 undefined
  if (!wc || wc.isDestroyed()) return
  entry.focusEmulation = (async () => {
    try {
      const dbg = wc.debugger
      if (!dbg.isAttached()) dbg.attach('1.3')
      await dbg.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
    } catch (err) {
      entry.focusEmulation = null
      logger.warn({ err, accountId: entry.accountId }, 'Focus emulation unavailable')
    }
  })()
  return entry.focusEmulation
}

/**
 * 获取或创建账号的离屏执行视图（幂等）
 *
 * 创建要点（ADR-0006 隔离实验结论）：
 * - 必须显式 loadURL('about:blank')：未加载过任何页面的视图上 executeJavaScript 永不返回
 * - offscreen 渲染：隐藏（甚至永不显示）状态下 capturePage 出真实图、定时器不节流；
 *   若 offscreen 不可用（个别平台异常），回退为普通渲染 + 防节流开关
 * - 返回 entry.ready：导航前 await，确保会话（UA/代理）与焦点模拟已就位
 */
export function ensureAccountView(account: Account): AccountViewEntry {
  const existing = views.get(account.id)
  if (existing) return existing

  const host = new BaseWindow({ width: 1440, height: 900, show: false })

  const view = new WebContentsView({
    webPreferences: {
      partition: partitionFor(account.id),
      offscreen: true,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  host.contentView.addChildView(view)

  const runtime: AccountRuntime = {
    accountId: account.id,
    status: 'starting',
    connected: false,
    startedAt: new Date().toISOString()
  }

  const entry: AccountViewEntry = {
    accountId: account.id,
    host,
    view,
    runtime,
    ready: Promise.resolve(),
    focusEmulation: null,
    lastOpenUrl: null,
    openUrlWaiters: []
  }
  views.set(account.id, entry)

  // window.open 捕获：记录 URL、唤醒等待者，拒绝弹新窗（详情页由主进程导航本视图打开）
  view.webContents.setWindowOpenHandler(({ url }) => {
    entry.lastOpenUrl = url
    const waiters = entry.openUrlWaiters
    entry.openUrlWaiters = []
    for (const wake of waiters) wake(url)
    logger.info({ accountId: account.id, url }, 'Captured window.open URL')
    return { action: 'deny' }
  })

  view.webContents.on('did-navigate', (_event, url) => {
    runtime.currentUrl = url
  })
  view.webContents.on('did-navigate-in-page', (_event, url) => {
    runtime.currentUrl = url
  })
  view.webContents.on('render-process-gone', (_event, details) => {
    logger.error({ accountId: account.id, details }, 'Account view renderer gone')
    runtime.status = 'error'
    runtime.lastError = `renderer gone: ${details.reason}`
    entry.focusEmulation = null
  })

  // 渲染进程重建后焦点模拟丢失，重新应用
  view.webContents.on('did-finish-load', () => {
    if (!entry.focusEmulation) void applyFocusEmulation(entry)
  })

  // 会话初始化 + 首屏 about:blank（executeJavaScript 前置条件）+ 焦点模拟
  entry.ready = (async () => {
    await ensureAccountSession(account)
    await view.webContents.loadURL('about:blank').catch(() => undefined)
    await applyFocusEmulation(entry)
  })()
  try {
    view.webContents.setFrameRate(60)
  } catch {
    // 旧版本无此 API 时忽略（offscreen 默认帧率仍可运行）
  }

  runtime.status = 'running'
  runtime.connected = true
  logger.info({ accountId: account.id }, 'Account view created (offscreen)')
  return entry
}

/**
 * 等待 window.open 捕获的 URL（C32「直播详情」点击后调用）。
 * 捕获到返回 URL；超时返回 null（调用方回退按 liveId 规则构造详情地址）。
 */
export function waitForWindowOpenUrl(entry: AccountViewEntry, timeoutMs = 15_000): Promise<string | null> {
  entry.lastOpenUrl = null
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const idx = entry.openUrlWaiters.indexOf(wake)
      if (idx >= 0) entry.openUrlWaiters.splice(idx, 1)
      resolve(entry.lastOpenUrl)
    }, timeoutMs)
    const wake = (url: string | null) => {
      clearTimeout(timer)
      resolve(url)
    }
    entry.openUrlWaiters.push(wake)
  })
}

/**
 * 打开账号登录窗（同分区可见窗口，供扫码）
 */
export async function openLoginWindow(account: Account, url: string): Promise<BrowserWindow> {
  closeLoginWindow(account.id)
  const ses = await ensureAccountSession(account)
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    title: `登录 · ${account.name}`,
    webPreferences: {
      session: ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  // 登录窗内的新窗口（如协议页）交给系统浏览器
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    void import('electron').then(({ shell }) => shell.openExternal(target))
    return { action: 'deny' }
  })
  void win.loadURL(url).catch((err: unknown) => {
    logger.warn({ err, accountId: account.id }, 'Login window load interrupted')
  })
  win.on('closed', () => {
    loginWindows.delete(account.id)
  })
  loginWindows.set(account.id, win)
  logger.info({ accountId: account.id }, 'Login window opened')
  return win
}

export function getLoginWindow(accountId: string): BrowserWindow | null {
  return loginWindows.get(accountId) ?? null
}

/** 关闭账号登录窗（登录成功或用户取消后调用） */
export function closeLoginWindow(accountId: string): boolean {
  const win = loginWindows.get(accountId)
  if (!win) return false
  loginWindows.delete(accountId)
  try {
    win.destroy()
  } catch (err) {
    logger.warn({ err, accountId }, 'Error closing login window')
  }
  logger.info({ accountId }, 'Login window closed')
  return true
}

/** 关闭并销毁账号视图与登录窗（账号删除 / 应用退出） */
export function closeAccountView(accountId: string): boolean {
  closeLoginWindow(accountId)
  const entry = views.get(accountId)
  if (!entry) return false
  views.delete(accountId)
  try {
    entry.host.contentView.removeChildView(entry.view)
    entry.view.webContents.close()
    entry.host.destroy()
  } catch (err) {
    logger.warn({ err, accountId }, 'Error closing account view')
  }
  logger.info({ accountId }, 'Account view closed')
  return true
}

export function getAccountView(accountId: string): AccountViewEntry | null {
  return views.get(accountId) ?? null
}

export function getAccountRuntimeEmbedded(accountId: string): AccountRuntime | null {
  return views.get(accountId)?.runtime ?? null
}

export function listEmbeddedRuntimes(): AccountRuntime[] {
  return Array.from(views.values()).map((entry) => entry.runtime)
}

/** 应用退出时关闭全部账号视图与登录窗 */
export function closeAllAccountViews(): void {
  for (const accountId of Array.from(views.keys())) {
    closeAccountView(accountId)
  }
}

export type { AccountViewEntry }
