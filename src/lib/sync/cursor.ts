/**
 * 同步游标：记录「上次与云端一致时」各类数据的指纹。
 *
 * 它不属于个人数据，只是同步水位：删掉最坏结果是多传一次，不会丢内容。
 * 因此不复用 record.ts 的信封，只由同步层（client.ts）读写。
 */
import { createStoredState } from '../storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from '../storage/keys'
import { RECORD_KINDS, type RecordKind } from './record'

export type CursorState = Partial<Record<RecordKind, string>>

const EMPTY: CursorState = {}

function sanitizeCursor(value: unknown): CursorState | null {
  if (!value || typeof value !== 'object') return null
  const out: CursorState = {}
  for (const kind of RECORD_KINDS) {
    const raw = (value as Record<string, unknown>)[kind]
    if (typeof raw === 'string' && raw) out[kind] = raw
  }
  return out
}

export const cursorStore = createStoredState<CursorState>({
  key: STORAGE_KEYS.recordsCursor,
  version: STORAGE_VERSION,
  fallback: EMPTY,
  sanitize: sanitizeCursor
})

/** 上次同步成功的指纹；没同步过返回空串。 */
export function lastSyncedHash(kind: RecordKind): string {
  return cursorStore.get()[kind] ?? ''
}

export function markSynced(kind: RecordKind, hash: string): void {
  cursorStore.set(prev => (prev[kind] === hash ? prev : { ...prev, [kind]: hash }))
}

/** 换身份 / 清空数据时水位作废：否则新设备会被旧指纹挡住不上传。 */
export function resetCursor(): void {
  cursorStore.set(() => EMPTY)
}
