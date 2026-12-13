/** 手势模板：9 点序号 0-8，从左上角起逐行排列。 */
export const GESTURE_PATTERN: readonly number[] = [0, 3, 6, 7, 8]

/** 逐点比对，长度不同即不匹配，避免前缀命中。 */
export function matchesPattern(
  drawn: readonly number[],
  pattern: readonly number[] = GESTURE_PATTERN
): boolean {
  return drawn.length === pattern.length && drawn.every((dot, index) => dot === pattern[index])
}
