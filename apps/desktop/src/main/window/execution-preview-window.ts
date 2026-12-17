import { BrowserWindow, ipcMain, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { is } from '@electron-toolkit/utils'
import { join } from 'path'
import { getExecutionPreviewTarget, hasExecutionPreview, readExecutionPreviews } from '../execution-preview'
import { openAccountInteractiveWindow } from './account-interactive-window'
import { getAccount } from '../store/accounts'
import { LIVE_LIST_URL, isTaobaoLoginPageUrl } from '../automation/taobao/live-platform-urls'

const previewWindows = new Map<string | undefined, BrowserWindow>()

function parseExecutionId(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) {
    throw new Error('Invalid execution ID')
  }
  return value
}

async function openPreviewWindow(executionId?: string): Promise<void> {
  const existing = previewWindows.get(executionId)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    if (existing.isVisible()) existing.focus()
    return
  }

  const win = new BrowserWindow({
    width: executionId ? 570 : 760,
    height: executionId ? 430 : 550,
    minWidth: 360,
    minHeight: 260,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    backgroundColor: '#111827',
    show: false,
    title: 'Browser Dock · 实时监看',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  previewWindows.set(executionId, win)
  win.once('closed', () => previewWindows.delete(executionId))
  win.once('ready-to-show', () => win.show())
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const hash = executionId ? `live-preview?execution=${encodeURIComponent(executionId)}` : 'live-preview'
  try {
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      const url = new URL(process.env['ELECTRON_RENDERER_URL'])
      url.hash = hash
      await win.loadURL(url.toString())
    } else {
      await win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
    }
  } catch (err) {
    if (!win.isDestroyed()) win.destroy()
    throw err
  }
}

export function registerExecutionPreviewIpc(getMainContents: () => WebContents | undefined): void {
  const isMainFrame = (event: IpcMainInvokeEvent): boolean =>
    Boolean(event.senderFrame && event.senderFrame === event.sender.mainFrame)
  const isPreviewContents = (contents: WebContents): boolean =>
    Array.from(previewWindows.values()).some((win) => !win.isDestroyed() && win.webContents === contents)

  ipcMain.handle('execution:previews', (event, value: unknown) => {
    const executionId = parseExecutionId(value)
    if (!isMainFrame(event) || (event.sender !== getMainContents() && !isPreviewContents(event.sender))) {
      throw new Error('Preview source is unavailable')
    }
    return readExecutionPreviews(executionId)
  })

  ipcMain.handle('execution:open-preview', async (event, value: unknown) => {
    if (!isMainFrame(event) || event.sender !== getMainContents()) {
      throw new Error('Preview window can only be opened from the main window')
    }
    const executionId = parseExecutionId(value)
    if (executionId && !hasExecutionPreview(executionId)) {
      throw new Error('任务已结束，实时画面已关闭')
    }
    await openPreviewWindow(executionId)
  })

  ipcMain.handle('execution:open-interactive', async (event, value: unknown) => {
    if (!isMainFrame(event) || event.sender !== getMainContents()) {
      throw new Error('Interactive window can only be opened from the main window')
    }
    const executionId = parseExecutionId(value)
    if (!executionId) throw new Error('Execution ID is required')
    const target = getExecutionPreviewTarget(executionId)
    if (!target) throw new Error('任务已结束，无法打开账号操作窗口')
    const account = getAccount(target.accountId)
    if (!account) throw new Error('账号不存在')
    const onLoginPage = target.status === 'waiting-user' || isTaobaoLoginPageUrl(target.url)
    await openAccountInteractiveWindow(account, !onLoginPage && target.url ? target.url : LIVE_LIST_URL)
  })
}
