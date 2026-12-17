import type { ExecutionStatus } from '../../../../shared/types'

export const statusMap: Record<ExecutionStatus, {
  label: string
  variant: 'success' | 'warning' | 'destructive' | 'secondary' | 'default'
}> = {
  queued: { label: '队列中', variant: 'secondary' },
  starting: { label: '启动中', variant: 'secondary' },
  'opening-view': { label: '打开账号窗口', variant: 'secondary' },
  'connecting-page': { label: '连接页面', variant: 'secondary' },
  'launching-browser': { label: '启动浏览器', variant: 'secondary' },
  'connecting-cdp': { label: '连接 CDP', variant: 'secondary' },
  'checking-login': { label: '检查登录', variant: 'secondary' },
  'waiting-page': { label: '等待页面', variant: 'secondary' },
  running: { label: '执行中', variant: 'default' },
  'waiting-user': { label: '等待用户', variant: 'warning' },
  retrying: { label: '重试中', variant: 'warning' },
  cancelling: { label: '取消中', variant: 'warning' },
  cancelled: { label: '已取消', variant: 'warning' },
  success: { label: '成功', variant: 'success' },
  failed: { label: '失败', variant: 'destructive' },
  timeout: { label: '超时', variant: 'destructive' }
}
