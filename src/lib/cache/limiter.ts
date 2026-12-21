/**
 * 并发闸门：把同一类外部请求压到固定并发内。
 *
 * 只用于「为一张封面 / 一份档案」的补查，不参与首屏关键路径：
 * 相似推荐一次要 12 张图，不限并发会瞬间打满上游站点与浏览器连接。
 */
export type Limiter = <T>(task: () => Promise<T>) => Promise<T>

export function createLimiter(concurrency: number): Limiter {
  let active = 0
  const queue: (() => void)[] = []

  const release = (): void => {
    active -= 1
    queue.shift()?.()
  }

  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const start = (): void => {
        active += 1
        task()
          .then(resolve, reject)
          .finally(release)
      }
      if (active < concurrency) start()
      else queue.push(start)
    })
}
