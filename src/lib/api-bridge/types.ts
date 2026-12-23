/**
 * 桥接层的公共类型契约。
 *
 * 与 cloud-functions 的 `onRequestXxx(context)` 约定一一对齐，
 * 让本地路由直接复用线上同一份 handler，而不是各写一套逻辑。
 */

/** EdgeOne 云函数注入的运行时环境变量。 */
export type CloudEnv = Record<string, string | undefined>

/** 云函数 handler 收到的上下文，字段与线上平台保持一致。 */
export interface CloudContext {
  request: Request
  env: CloudEnv
  params: Record<string, string>
}

/** 云函数 handler 的统一签名：同步或异步返回标准 Web Response。 */
export type CloudHandler = (context: CloudContext) => Response | Promise<Response>

/** 本桥接层关注的 HTTP 方法。DELETE 供 /api/records 的「删除我的云端数据」使用。 */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'
