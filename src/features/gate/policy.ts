/**
 * 门禁决策：纯函数，不依赖 Next、不读写 Cookie。
 *
 * middleware 只负责把请求事实（路径、是否已解锁、next 参数）喂进来，
 * 再把返回值翻译成 HTTP 响应。这样规则可以单测，也能被别的运行时复用。
 */

import { sanitizeNext } from '../../lib/deeplink'

/** 锁屏页所在路径。 */
export const LOCK_PATH = '/'
/** 解锁后的默认落点。 */
export const APP_PATH = '/jilaotv'

export interface GateInput {
  /** 构建期开关；关闭时视为无锁，只保留入口页到应用的跳转。 */
  enabled: boolean
  pathname: string
  /** 原始查询串，含前导 `?`；用于拼回跳地址，不能丢参数。 */
  search: string
  /** 是否持有有效的 jt 令牌。关闭锁屏时调用方无需计算，传 false 即可。 */
  unlocked: boolean
  /** 分享链接带回的 next 参数，未经校验。 */
  next: string | null
}

export type GateDecision =
  | { type: 'pass' }
  | { type: 'redirect'; to: string }

/** 只允许站内深链作为落点，非法值一律回落默认页。 */
export function resolveDestination(next: string | null): string {
  return sanitizeNext(next) ?? APP_PATH
}

export function decideGate(input: GateInput): GateDecision {
  const { enabled, pathname, search, unlocked, next } = input

  // 锁屏关闭：入口页没有存在意义，直接送到应用；其余路径全部放行。
  if (!enabled) {
    return pathname === LOCK_PATH ? { type: 'redirect', to: resolveDestination(next) } : { type: 'pass' }
  }

  // 入口页本身就是锁屏：已解锁则跳走，未解锁则留下渲染。
  if (pathname === LOCK_PATH) {
    return unlocked ? { type: 'redirect', to: resolveDestination(next) } : { type: 'pass' }
  }

  // 站内其他页面：未解锁统一回锁屏，并原样带回 pathname + search。
  if (!unlocked) {
    return { type: 'redirect', to: `${LOCK_PATH}?next=${encodeURIComponent(pathname + search)}` }
  }

  return { type: 'pass' }
}
