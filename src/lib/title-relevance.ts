const normalize = (value: string) =>
  value.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

const bigrams = (value: string): string[] =>
  value.length < 2
    ? value
      ? [value]
      : []
    : Array.from({ length: value.length - 1 }, (_, i) => value.slice(i, i + 2))

/**
 * 片名相似度（0~1）：完全一致最高，包含次之，其余按字符二元组重合度递减。
 * 用于「按片名」排序，不依赖拼音或字典序。
 */
export function titleRelevance(title: string, target: string): number {
  const a = normalize(title)
  const b = normalize(target)
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.includes(b) || b.includes(a)) {
    const shorter = Math.min(a.length, b.length)
    const longer = Math.max(a.length, b.length)
    return 0.8 + 0.19 * (shorter / longer)
  }
  const left = bigrams(a)
  const right = bigrams(b)
  if (left.length === 0 || right.length === 0) return 0
  const pool = [...right]
  let common = 0
  for (const gram of left) {
    const index = pool.indexOf(gram)
    if (index >= 0) {
      common += 1
      pool.splice(index, 1)
    }
  }
  return (2 * common) / (left.length + right.length)
}
