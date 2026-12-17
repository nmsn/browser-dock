/**
 * 淘宝直播中控台（liveplatform）页面地址
 *
 * 直播计划列表页是工具的工作首页：登录失效会 302 到登录页
 * （login.taobao.com/havanaone/login/login.htm，redirectURL 带回跳地址），
 * 执行任务时由列表页搜索场次并进入详情（中控台）页。
 */

export const LIVE_LIST_URL = 'https://liveplatform.taobao.com/restful/index/live/list'

/** 登录页 host / 路径前缀（实页验证：退出登录后 liveplatform 会跳到这里） */
export const LOGIN_URL_PREFIX = 'https://login.taobao.com/havanaone/login/'

export function isLivePlatformUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && parsed.hostname === 'liveplatform.taobao.com'
  } catch {
    return false
  }
}

export function isTaobaoLoginPageUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && parsed.host === 'login.taobao.com' && parsed.pathname.includes('/havanaone/login/')
  } catch {
    return url.startsWith(LOGIN_URL_PREFIX)
  }
}
