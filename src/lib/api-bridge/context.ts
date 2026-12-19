/**
 * EdgeOne 上下文构造层。
 *
 * 云函数签名是 `onRequestXxx({ request, env, params })`。本地没有平台注入，
 * 由这里用等价的字段补齐：
 * - request：NextRequest 本身就是标准 Request 的子类，直接透传；
 * - env：本地读 process.env，线上由平台注入，handler 侧读法一致；
 * - params：这些 handler 都从 query/body 取参，不用动态路由参数，传空对象。
 *
 * 把「平台差异」收敛在这一个文件，handler 与分发层都不感知运行环境。
 */

import type { NextRequest } from 'next/server'
import type { CloudContext, CloudEnv } from './types'

/** 只在服务端调用；process.env 在 Next.js 构建期会被内联，运行时读取安全。 */
function readEnv(): CloudEnv {
  return process.env as CloudEnv
}

export function createContext(request: NextRequest): CloudContext {
  return {
    request,
    env: readEnv(),
    params: {}
  }
}
