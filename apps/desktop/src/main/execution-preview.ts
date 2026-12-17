import { nativeImage, type NativeImage, type WebContents } from 'electron'
import type { CdpClient } from './chrome/cdp-client'
import { isExecutionFinished } from '../shared/execution-status'
import type { ExecutionPreview, ExecutionStatus } from '../shared/types'

type Frame = NonNullable<ExecutionPreview['frame']>
type Capture = () => Promise<Omit<Frame, 'capturedAt'> | undefined>

interface PreviewEntry {
  preview: ExecutionPreview
  capture?: Capture
  capturing: boolean
  lastRequestAt: number
}

const previews = new Map<string, PreviewEntry>()
const maxFrameWidth = 720
const captureIntervalMs = 250
const viewerTimeoutMs = 1000
let lastOverviewRequestAt = Number.NEGATIVE_INFINITY

export function trackExecutionPreview(
  details: Pick<ExecutionPreview, 'executionId' | 'accountId' | 'accountName' | 'taskName'>
): void {
  previews.set(details.executionId, {
    preview: { ...details, status: 'queued' },
    capturing: false,
    lastRequestAt: Number.NEGATIVE_INFINITY
  })
}

export function updateExecutionPreview(executionId: string, status: ExecutionStatus): void {
  if (isExecutionFinished(status)) {
    previews.delete(executionId)
    return
  }
  const entry = previews.get(executionId)
  if (entry) entry.preview.status = status
}

export function hasExecutionPreview(executionId: string): boolean {
  return previews.has(executionId)
}

/** 正在执行的任务对应的账号与当前页面（供主窗口打开账号操作窗） */
export function getExecutionPreviewTarget(executionId: string): { accountId: string; url: string; status: ExecutionStatus } | undefined {
  const entry = previews.get(executionId)
  if (!entry) return undefined
  return { accountId: entry.preview.accountId, url: entry.preview.frame?.url ?? '', status: entry.preview.status }
}

function encodeFrame(image: NativeImage): string | undefined {
  if (image.isEmpty()) return undefined
  const resized = image.getSize().width > maxFrameWidth ? image.resize({ width: maxFrameWidth }) : image
  return resized.toJPEG(65).toString('base64')
}

function captureFrame(entry: PreviewEntry): void {
  if (!entry.capture || entry.capturing) return
  if (entry.preview.frame && Date.now() - entry.preview.frame.capturedAt < captureIntervalMs) return

  entry.capturing = true
  void entry.capture().then((frame) => {
    if (frame) entry.preview.frame = { ...frame, capturedAt: Date.now() }
  }).catch(() => undefined).finally(() => {
    entry.capturing = false
  })
}

function attachSource(executionId: string, capture: Capture): void {
  const entry = previews.get(executionId)
  if (!entry) return
  entry.capture = capture
  if (Date.now() - Math.max(lastOverviewRequestAt, entry.lastRequestAt) < viewerTimeoutMs) {
    captureFrame(entry)
  }
}

export function attachEmbeddedPreview(executionId: string, contents: WebContents): void {
  attachSource(executionId, async () => {
    if (contents.isDestroyed()) return undefined
    const url = contents.getURL()
    const loading = contents.isLoadingMainFrame()
    const jpeg = encodeFrame(await contents.capturePage(undefined, { stayHidden: true }))
    return jpeg ? { jpeg, url, loading } : undefined
  })
}

export function attachExternalPreview(executionId: string, cdp: CdpClient): void {
  attachSource(executionId, async () => {
    const [screenshot, page] = await Promise.all([
      cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: 70 }),
      cdp.send<{ result?: { value?: { url: string; loading: boolean } } }>('Runtime.evaluate', {
        expression: '({ url: location.href, loading: document.readyState !== "complete" })',
        returnByValue: true
      }).catch(() => undefined)
    ])
    const jpeg = encodeFrame(nativeImage.createFromBuffer(Buffer.from(screenshot.data, 'base64')))
    const info = page?.result?.value
    return jpeg ? { jpeg, url: info?.url ?? '', loading: info?.loading ?? true } : undefined
  })
}

export function readExecutionPreviews(executionId?: string): ExecutionPreview[] {
  const now = Date.now()
  if (executionId) {
    const entry = previews.get(executionId)
    if (!entry) return []
    entry.lastRequestAt = now
    captureFrame(entry)
    return [entry.preview]
  }

  lastOverviewRequestAt = now
  return Array.from(previews.values(), (entry) => {
    captureFrame(entry)
    return entry.preview
  })
}
