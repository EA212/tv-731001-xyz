/** 与门禁服务端交互的唯一出口：组件不关心 URL、状态码和 Cookie。 */
export async function requestUnlock(): Promise<void> {
  const response = await fetch('/api/unlock', {
    method: 'POST',
    credentials: 'same-origin',
  })
  if (!response.ok) throw new Error(`unlock failed: ${response.status}`)
}
