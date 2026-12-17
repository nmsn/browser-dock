import type { ExecutionStatus } from './types'

export function isExecutionFinished(status: ExecutionStatus): boolean {
  return status === 'success' || status === 'failed' || status === 'cancelled' || status === 'timeout'
}
