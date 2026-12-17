import type { Account } from '../../shared/types'
import { buildLiveDetailUrl, LIVE_DETAIL_URL_PREFIX } from '../automation/taobao/live-detail-url'
import { closeAccountInteractiveWindow, openAccountInteractiveWindow } from './account-interactive-window'

/**
 * 「打开中控台」入口（账号管理页）
 * 置顶小窗沿用账号会话，无需创建或执行任务即可查看 / 手动操作中控台。
 */

const controlPage = new URL(LIVE_DETAIL_URL_PREFIX)

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value)
  } catch {
    return undefined
  }
}

function resolveLiveControlUrl(input: unknown): string {
  if (typeof input !== 'string') throw new Error('请输入淘宝直播中控台链接或场次 ID')
  const value = input.trim()
  let liveId = value
  if (!/^\d+$/.test(value)) {
    const url = parseUrl(value)
    if (url?.origin !== controlPage.origin || url.pathname !== controlPage.pathname || url.username || url.password) {
      throw new Error('请输入淘宝直播中控台链接或场次 ID')
    }
    liveId = url.searchParams.get('liveId') ?? ''
  }
  const url = /^\d+$/.test(liveId) && buildLiveDetailUrl(liveId)
  if (!url) throw new Error('直播场次 ID 格式无效')
  return url
}

export function isTaobaoNavigation(value: string): boolean {
  const url = parseUrl(value)
  return Boolean(url?.protocol === 'https:' && !url.username && !url.password && (
    url.hostname === 'taobao.com' || url.hostname.endsWith('.taobao.com')
  ))
}

export async function openLiveControlWindow(account: Account, input: unknown): Promise<void> {
  const url = resolveLiveControlUrl(input)
  try {
    await openAccountInteractiveWindow(account, url, {
      title: `直播中控台 · ${account.name}`,
      width: 880,
      height: 640,
      alwaysOnTop: true,
      isNavigationAllowed: isTaobaoNavigation
    })
  } catch (error) {
    if (error instanceof Error && error.message.includes('ERR_ABORTED')) return
    throw new Error('无法打开中控台，请检查网络和账号登录状态', { cause: error })
  }
}

export function closeLiveControlWindow(accountId: string): void {
  closeAccountInteractiveWindow(accountId)
}
