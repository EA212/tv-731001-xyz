/**
 * 收藏的存储适配层：read(uid) / write(uid, text)。
 *
 * 与观看历史分开两个命名空间（`jilaotv-history` / `jilaotv-favorites`），
 * 原因不是容量，而是语义：历史是"看到哪了"，收藏是"喜欢什么"，
 * 各自会被不同的功能消费（续播 / 推荐），混存会让任何一边加字段都变成迁移。
 *
 * 值就是一行一个片名的纯文本，没有时间戳、没有线路、没有导演——
 * 现在的搜索接口不返回导演，凭空补一个只会给推荐喂噪声。
 */

export const STORE_NAME = 'jilaotv-favorites'
const KEY_PREFIX = 'f_'

const keyFor = uid => `${KEY_PREFIX}${uid}`

/**
 * 用任意 `{ get, set }` 后端构造存储，便于单测注入内存实现。
 * @param {{ get(key: string, options?: object): Promise<any>, set(key: string, value: string): Promise<void> }} backing
 */
export function createFavoritesStore(backing) {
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
 * 懒加载 SDK：SDK 缺失或环境不对时只让这个端点 503，
 * 不会拖累同进程里的搜索、策展与历史同步。
 * 首次调用会自动创建同名命名空间，控制台不需要任何配置。
 */
export function openFavoritesStore() {
  if (!opening) {
    opening = (async () => {
      const { getStore } = await import('@edgeone/pages-blob')
      return createFavoritesStore(getStore({ name: STORE_NAME, consistency: 'strong' }))
    })().catch(error => {
      opening = null
      throw error
    })
  }
  return opening
}
