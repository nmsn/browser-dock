import { ExternalLink, LoaderCircle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ExecutionPreview } from '../../../../shared/types'
import { statusMap } from './status'
import { useExecutionPreviews } from './useExecutionPreviews'

function openPreview(executionId?: string): void {
  void window.dock.executionOpenPreview(executionId).catch((error: Error) => {
    window.alert(error.message)
  })
}

function openInteractive(executionId: string): void {
  void window.dock.executionOpenInteractive(executionId).catch((error: Error) => {
    window.alert(error.message)
  })
}

export function OpenLivePreviewButton({
  executionId,
  compact = false
}: {
  executionId?: string
  compact?: boolean
}) {
  const label = executionId ? '查看此任务的实时画面' : '打开监看小窗'
  const iconOnly = compact || Boolean(executionId)

  return (
    <Button
      variant={executionId ? 'ghost' : 'outline'}
      size={iconOnly ? 'icon' : 'default'}
      aria-label={label}
      title={label}
      onClick={() => openPreview(executionId)}
    >
      <ExternalLink className="h-4 w-4" />
      {!iconOnly && label}
    </Button>
  )
}

function PreviewFrame({ preview, finished }: { preview: ExecutionPreview; finished: boolean }) {
  const { frame } = preview
  const stale = Boolean(frame && Date.now() - frame.capturedAt > 2500)
  return (
    <div className="relative grid aspect-video place-items-center overflow-hidden bg-slate-950 text-slate-300">
      {frame ? (
        <img
          className="absolute inset-0 h-full w-full select-none object-contain"
          draggable={false}
          src={`data:image/jpeg;base64,${frame.jpeg}`}
          alt={`${preview.accountName}的任务页面`}
        />
      ) : (
        <p className="text-sm">{finished ? '没有可显示的画面' : '等待页面画面…'}</p>
      )}
      {!finished && (stale || frame?.loading) && (
        <span className="absolute top-2 left-2 flex items-center gap-1.5 rounded bg-slate-950/85 px-2 py-1 text-xs text-white">
          <LoaderCircle className="h-3 w-3 animate-spin" />
          {stale ? '等待画面更新' : '页面加载中'}
        </span>
      )}
    </div>
  )
}

export function PreviewCard({
  preview,
  finished = false,
  compact = false
}: {
  preview: ExecutionPreview
  finished?: boolean
  compact?: boolean
}) {
  const status = statusMap[preview.status]
  const { frame } = preview
  const waiting = preview.status === 'waiting-user'
  const badge = (
    <Badge variant={waiting ? 'warning' : finished ? 'secondary' : status.variant} className={cn('shrink-0', waiting && 'animate-pulse')}>
      {waiting ? '等待登录' : finished ? '任务已结束' : status.label}
    </Badge>
  )

  if (compact) {
    const label = waiting
      ? `打开 ${preview.accountName} 的账号操作窗（等待登录）`
      : `打开 ${preview.accountName} 的账号操作窗`
    return (
      <button
        type="button"
        className={cn(
          'group w-44 shrink-0 overflow-hidden rounded-lg border bg-card text-left transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          waiting && 'border-yellow-500 ring-1 ring-yellow-500'
        )}
        aria-label={label}
        title={label}
        onClick={() => openInteractive(preview.executionId)}
      >
        <PreviewFrame preview={preview} finished={finished} />
        <div className="flex items-center gap-2 px-2 py-1.5">
          <span className="min-w-0 flex-1 truncate text-xs font-medium" title={preview.taskName}>
            {preview.accountName}
          </span>
          {badge}
        </div>
      </button>
    )
  }

  return (
    <article className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <header className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium" title={preview.accountName}>{preview.accountName}</h3>
          <p className="truncate text-xs text-muted-foreground" title={preview.taskName}>{preview.taskName}</p>
        </div>
        {badge}
      </header>
      <PreviewFrame preview={preview} finished={finished} />
      {frame?.url && (
        <p className="truncate px-3 py-2 text-xs text-muted-foreground" title={frame.url}>{frame.url}</p>
      )}
    </article>
  )
}

export function LivePreview({ executionId }: { executionId?: string }) {
  const { previews: allPreviews, loaded, failed } = useExecutionPreviews()
  const previews = executionId
    ? allPreviews.filter((item) => item.executionId === executionId)
    : allPreviews
  const finished = Boolean(executionId && loaded && previews.length === 0)
  const emptyText = finished ? '任务已结束' : loaded ? '等待任务开始' : '正在连接画面…'

  return (
    <div className="space-y-3">
      {failed && <p role="status" className="text-sm text-destructive">画面连接中断，正在重试</p>}
      {previews.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className={previews.length > 1 ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'grid max-w-3xl gap-3'}>
          {previews.map((preview) => (
            <PreviewCard key={preview.executionId} preview={preview} finished={finished} />
          ))}
        </div>
      )}
    </div>
  )
}

export function LivePreviewWindow({ executionId }: { executionId?: string }) {
  return (
    <main className="min-h-screen space-y-3 bg-background p-3 text-foreground">
      <h1 className="text-sm font-semibold">{executionId ? '任务实时画面' : '实时监看'}</h1>
      <LivePreview executionId={executionId} />
    </main>
  )
}
