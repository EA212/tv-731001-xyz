/** 与门禁服务端交互的唯一出口：组件不关心 URL、状态码和 Cookie。 */
import { request } from '@/lib/cache/http'

/** 门禁属于安全边界：直通统一出口，不读缓存也不写缓存。 */
export async function requestUnlock(): Promise<void> {
  await request('/api/unlock', { method: 'POST', credentials: 'same-origin' })
}
