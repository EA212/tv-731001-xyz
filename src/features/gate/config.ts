/**
 * 锁屏开关。构建期常量，默认开启。
 *
 * 关闭方式：构建时设 NEXT_PUBLIC_GATE_ENABLED=off（也接受 false / 0 / no）。
 * 关闭后：
 *   - middleware 不再校验 jt Cookie，任何页面直接放行；
 *   - 入口 `/` 直接跳到 /jilaotv（或 next 参数指向的站内地址）；
 *   - /api/unlock 返回 404，锁屏页面不会被渲染。
 *
 * 用 NEXT_PUBLIC_ 前缀，是为了让同一个值在构建时同时内联进 middleware 与客户端包，
 * 避免出现"前端关了、服务端还拦"这类不一致。它是编译期常量，不是运行时开关。
 */

const FALSY = new Set(['off', 'false', '0', 'no'])

export const GATE_ENABLED = !FALSY.has(
  (process.env.NEXT_PUBLIC_GATE_ENABLED ?? '').trim().toLowerCase()
)
