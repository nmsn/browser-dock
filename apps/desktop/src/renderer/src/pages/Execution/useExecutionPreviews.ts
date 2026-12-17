import { useEffect } from 'react'
import { create } from 'zustand'
import type { ExecutionPreview } from '../../../../shared/types'

const refreshIntervalMs = 300

interface ExecutionPreviewsState {
  previews: ExecutionPreview[]
  loaded: boolean
  failed: boolean
  subscribers: number
  subscribe: () => () => void
}

let timer: ReturnType<typeof setTimeout> | undefined
let requesting = false
let active = false

function schedule(): void {
  clearTimeout(timer)
  if (active && !document.hidden) timer = setTimeout(() => void refresh(), refreshIntervalMs)
}

async function refresh(): Promise<void> {
  clearTimeout(timer)
  if (!active || requesting || document.hidden) return
  requesting = true
  try {
    const previews = await window.dock.executionPreviews()
    if (!active) return
    useExecutionPreviewsStore.setState({ previews, loaded: true, failed: false })
  } catch {
    if (active) useExecutionPreviewsStore.setState({ failed: true })
  } finally {
    requesting = false
    schedule()
  }
}

function handleVisibilityChange(): void {
  clearTimeout(timer)
  if (!document.hidden) void refresh()
}

export const useExecutionPreviewsStore = create<ExecutionPreviewsState>((set, get) => ({
  previews: [],
  loaded: false,
  failed: false,
  subscribers: 0,
  subscribe: () => {
    const subscribers = get().subscribers + 1
    set({ subscribers })
    if (subscribers === 1) {
      active = true
      document.addEventListener('visibilitychange', handleVisibilityChange)
      void refresh()
    }
    return () => {
      const remaining = get().subscribers - 1
      set({ subscribers: Math.max(remaining, 0) })
      if (remaining <= 0) {
        active = false
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
    }
  }
}))

export function useExecutionPreviews(): {
  previews: ExecutionPreview[]
  loaded: boolean
  failed: boolean
} {
  const previews = useExecutionPreviewsStore((state) => state.previews)
  const loaded = useExecutionPreviewsStore((state) => state.loaded)
  const failed = useExecutionPreviewsStore((state) => state.failed)
  const subscribe = useExecutionPreviewsStore((state) => state.subscribe)

  useEffect(() => subscribe(), [subscribe])

  return { previews, loaded, failed }
}
