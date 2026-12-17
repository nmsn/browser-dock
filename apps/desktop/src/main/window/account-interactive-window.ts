import { BrowserWindow, shell } from 'electron'
import type { Account } from '../../shared/types'
import { ensureAccountSession, getAccountSession, getAccountView } from './manager'

/**
 * 账号操作窗（可见、可交互、同分区会话）
 *
 * 离屏执行视图不上屏（offscreen 走位图路径），用户要"放大并手动操作页面"时
 * 不能复用它，只能在同一 `persist:account-<id>` 分区再开一个可见窗口：
 - cookie / localStorage 与执行视图即时互通 → 这里登录，执行视图下一次导航即已登录
 - 每账号一个窗口，重复打开只做聚焦/导航，避免同一账号开出一堆窗口
 - sandbox + contextIsolation，无 preload；页面拿不到 Node
 - 导航只放行调用方允许的 URL（默认 http/https），window.open 交给系统浏览器
 */

export interface InteractiveWindowOptions {
  title?: string
  width?: number
  height?: number
  alwaysOnTop?: boolean
  isNavigationAllowed?: (url: string) => boolean
}

interface InteractiveWindowEntry {
  window: BrowserWindow
  ready: Promise<unknown>
}

const windows = new Map<string, InteractiveWindowEntry>()

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
  } catch {
    return false
  }
}

function createInteractiveWindow(account: Account, options: InteractiveWindowOptions): InteractiveWindowEntry {
  const isNavigationAllowed = options.isNavigationAllowed ?? isHttpUrl
  const window = new BrowserWindow({
    title: options.title ?? `账号操作 · ${account.name}`,
    width: options.width ?? 1100,
    height: options.height ?? 800,
    minWidth: 420,
    minHeight: 320,
    alwaysOnTop: options.alwaysOnTop ?? false,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      session: getAccountSession(account.id),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  window.on('page-title-updated', (event) => event.preventDefault())
  window.webContents.on('will-navigate', (event) => {
    if (!isNavigationAllowed(event.url)) event.preventDefault()
  })
  window.webContents.on('will-redirect', (event) => {
    if (event.isMainFrame && !isNavigationAllowed(event.url)) event.preventDefault()
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.once('closed', () => windows.delete(account.id))
  const entry: InteractiveWindowEntry = {
    window,
    ready: getAccountView(account.id)?.ready ?? ensureAccountSession(account)
  }
  windows.set(account.id, entry)
  return entry
}

/**
 * 打开（或复用）账号的操作窗并导航到 url。
 * 复用已有窗口时只应用 alwaysOnTop 与目标 URL，不重建。
 */
export async function openAccountInteractiveWindow(
  account: Account,
  url: string,
  options: InteractiveWindowOptions = {}
): Promise<BrowserWindow> {
  const entry = windows.get(account.id) ?? createInteractiveWindow(account, options)
  const { window } = entry
  try {
    await entry.ready
    if (window.isDestroyed()) throw new Error('账号操作窗口已关闭')
    window.setAlwaysOnTop(options.alwaysOnTop ?? false)
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    if (window.webContents.getURL() !== url) await window.loadURL(url)
  } catch (error) {
    if (window.isDestroyed()) {
      throw error instanceof Error ? error : new Error(String(error))
    }
    if (error instanceof Error && error.message.includes('ERR_ABORTED')) return window
    if (!window.webContents.getURL()) window.destroy()
    throw new Error('无法打开账号操作窗口，请检查网络', { cause: error })
  }
  return window
}

export function getAccountInteractiveWindow(accountId: string): BrowserWindow | null {
  const window = windows.get(accountId)?.window
  return window && !window.isDestroyed() ? window : null
}

export function closeAccountInteractiveWindow(accountId: string): void {
  getAccountInteractiveWindow(accountId)?.destroy()
}
