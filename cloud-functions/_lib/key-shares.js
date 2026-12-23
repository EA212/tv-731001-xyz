/**
 * 密钥份额还原（TMDb / OMDb 共用）。
 *
 * 份额由 scripts/generate-key-shares.js 生成：
 *   cipher = key XOR mask
 *   shareA = cipher XOR stream(seedB)   -> 还原需要 B 模块的 seedB
 *   shareB = mask   XOR stream(seedA)   -> 还原需要 A 模块的 seedA
 * 两个份额文件各自只有一串看似随机的数字，单独看任何一个都推不出 key。
 *
 * 明文只在本函数栈内存在，用完立刻清空中间数组；
 * 份额不匹配时抛错，宁可失败也不要发出带错误 key 的请求。
 */

/** 与 scripts/generate-key-shares.js 中完全一致的伪随机字节流。 */
export function stream(seed, n) {
  let x = seed >>> 0
  const out = []
  for (let i = 0; i < n; i++) {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x >>>= 0
    x ^= x << 5
    x >>>= 0
    out.push(x & 0xff)
  }
  return out
}

/**
 * 由两份份额还原出密钥明文。
 *
 * @param {{ seedA: number, shareA: number[], seedB: number, shareB: number[], length: number, label: string, pattern?: RegExp }} input
 *   pattern 可选：不传时默认按十六进制校验（TMDb / OMDb）；Trakt 的 Client ID 区分大小写，要传自己的 RegExp。
 * @returns {string} 密钥明文（长度为 length）
 */
export function deriveKeyFromShares({ seedA, shareA, seedB, shareB, length, label, pattern }) {
  const a = shareA.slice()
  const b = shareB.slice()
  const fromB = stream(seedB, a.length)
  const fromA = stream(seedA, b.length)
  const chars = []

  for (let i = 0; i < a.length; i++) {
    const cipher = a[i] ^ fromB[i]
    const mask = b[i] ^ fromA[i]
    chars.push(cipher ^ mask)
  }

  const key = String.fromCharCode(...chars)

  // 缩短明文在内存中的驻留时间
  a.fill(0)
  b.fill(0)
  fromA.fill(0)
  fromB.fill(0)
  chars.fill(0)

  const check = pattern ?? new RegExp(`^[a-f0-9]{${length}}$`)
  if (!check.test(key)) {
    throw new Error(`${label} 密钥份额不匹配，请重新执行份额生成脚本`)
  }
  return key
}
