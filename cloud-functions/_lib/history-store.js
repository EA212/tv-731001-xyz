/**
 * 观看历史的存储适配层：对外只有 read(uid) / write(uid, text)。
 *
 * 当前后端是 Blob（`@edgeone/pages-blob`，目前仅有 Node SDK，所以端点放在
 * cloud-functions 而不是边缘函数）。Key 与 Value 刻意和 KV 版完全一致：
 * 对象名 `h_<UID>`，内容就是同样的行文本。KV 开通后可以按 key 原样搬迁，
 * 协议层与前端一行都不用改。
 *
 * 读一律走强一致：另一台设备刚写完，这台设备马上拉取时必须能看到，
 * 否则客户端合并后会拿旧集合覆盖新集合。写入本身就是主存储，无需额外参数。
 */

/**
 * v2：天字段从 base36 改为 base62（区分大小写），线格式不兼容旧数据，
 * 直接换命名空间重新开始；旧命名空间 jilaotv-history 成为废弃数据，
 * 可在控制台整体删除。
 */
export const STORE_NAME = 'jilaotv-history-v2'
const KEY_PREFIX = 'h_'

const keyFor = uid => `${KEY_PREFIX}${uid}`

/**
 * 用任意 `{ get, set }` 后端构造存储，便于单测注入内存实现。
 * @param {{ get(key: string, options?: object): Promise<any>, set(key: string, value: string): Promise<void> }} backing
 */
export function createHistoryStore(backing) {
  return {
    async read(uid) {
      const text = await backing.get(keyFor(uid), { consistency: 'strong' })
      return typeof text === 'string' ? text : ''
    },
    async write(uid, text) {
      await backing.set(keyFor(uid), text)
    }
  }
}

let opening = null

/**
 * 懒加载 SDK：只有真正处理历史请求时才加载，SDK 缺失或环境不对时
 * 只让这个端点 503，不会拖累同进程里的搜索/策展函数。
 * 首次调用会自动创建同名命名空间，控制台不需要任何配置。
 */
export function openHistoryStore() {
  if (!opening) {
    opening = (async () => {
      const { getStore } = await import('@edgeone/pages-blob')
      return createHistoryStore(getStore({ name: STORE_NAME, consistency: 'strong' }))
    })().catch(error => {
      opening = null
      throw error
    })
  }
  return opening
}
