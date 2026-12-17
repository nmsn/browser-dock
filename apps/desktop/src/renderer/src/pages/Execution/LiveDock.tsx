import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Monitor } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OpenLivePreviewButton, PreviewCard } from './LivePreview'
import { useExecutionPreviews } from './useExecutionPreviews'

const collapsedStorageKey = 'browser-dock.liveDock.collapsed'

function readCollapsed(): boolean {
  return window.localStorage.getItem(collapsedStorageKey) === '1'
}

export function LiveDock() {
  const { previews, loaded, failed } = useExecutionPreviews()
  const [collapsed, setCollapsed] = useState(readCollapsed)

  useEffect(() => {
    window.localStorage.setItem(collapsedStorageKey, collapsed ? '1' : '0')
  }, [collapsed])

  const waiting = previews.filter((preview) => preview.status === 'waiting-user').length
  const summary = failed
    ? '画面连接中断，正在重试'
    : !loaded
      ? '正在连接…'
      : previews.length === 0
        ? '暂无进行中的任务'
        : waiting > 0
          ? `${waiting} 个任务等待登录，点击缩略图处理`
          : `${previews.length} 个任务进行中`
  const toggleLabel = collapsed ? '展开实时监看' : '收起实时监看'

  return (
    <section aria-label="实时监看" className="shrink-0 border-t bg-card">
      <header className="flex h-10 items-center gap-2 px-3">
        <Monitor className="h-4 w-4 shrink-0 text-muted-foreground" />
        <h2 className="shrink-0 text-sm font-medium">实时监看</h2>
        <p role="status" className="min-w-0 truncate text-xs text-muted-foreground">{summary}</p>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <OpenLivePreviewButton compact />
          <Button
            variant="ghost"
            size="icon"
            aria-label={toggleLabel}
            title={toggleLabel}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
        </div>
      </header>
      {!collapsed && previews.length > 0 && (
        <div className="flex gap-3 overflow-x-auto px-3 pb-3">
          {previews.map((preview) => (
            <PreviewCard key={preview.executionId} preview={preview} compact />
          ))}
        </div>
      )}
    </section>
  )
}
