'use client'

import { SYNC_COOKIE, UID_COOKIE } from './uid'
import { clearCaches } from './cache'

/**
 * 全量重置：把站点在这台浏览器上留下的东西一次抹掉，回到「第一次访问」的状态。
 *
 * 与个人浮层里的「清空历史 / 清空搜索记录」刻意不共用实现：
 * 那两个动作只清某个 store 的内容，作用域单一、可单独解释；
 * 这里是整域清空——偏好、身份镜像、观看历史、搜索记录、策展缓存一起走，
 * 并把 uid / sl Cookie 置空，下一次请求由 middleware 重新签发一个新的匿名 UID。
 * 复用前者的函数会让「清一条历史」和「换一个人」共用一条代码路径，
 * 将来任何一边调整作用域都会悄悄改掉另一边。
 *
 * 手势解锁的 jt Cookie 是 HttpOnly，脚本既读不到也删不掉，这是有意的：
 * 重置数据不该顺带把用户再锁在门外一次。想回到未解锁状态，只能等它自然过期。
 */

/** 脚本可写的 Cookie：uid 是签名身份，sl 是同步通道的限流时刻。 */
const RESET_COOKIES = [UID_COOKIE, SYNC_COOKIE]

function expireCookie(name: string): void {
  // Cookie 的身份是 (name, domain, path)：这里都写在 Path=/，删除也必须带同一个 path。
  // Secure 只在 https 下加，否则本地 http 调试时这条删除会被浏览器忽略。
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${secure}`
}

/**
 * 清空本机数据。调用方负责随后刷新页面——
 * 拆成两步是为了能单独测「清干净了没有」，而不必在测试里跑导航。
 */
export async function clearBrowserState(): Promise<void> {
  // 先清 sessionStorage：残留的会话态会让「新用户」看到上一个人的界面。
  try {
    window.sessionStorage.clear()
  } catch {
    // 隐私模式或存储被禁用：没有可清的东西，继续往下走。
  }

  try {
    window.localStorage.clear()
  } catch {
    // 同上。清不掉也不该阻塞 Cookie 的吊销——那才是换身份的关键一步。
  }

  // 缓存层（含 IndexedDB）不随 localStorage 一起消失，必须显式清一次。
  await clearCaches()

  for (const name of RESET_COOKIES) expireCookie(name)
}

/** 清空并回到入口页：由服务端重新下发 UID，避免前端自造一个没有签名的 ID。 */
export async function resetAndReload(): Promise<void> {
  await clearBrowserState()
  // replace 而不是 assign：重置后不该还能用「后退」回到上一个人的页面。
  window.location.replace('/')
}
