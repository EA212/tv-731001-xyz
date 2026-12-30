'use client'

import { useCallback } from 'react'
import { createStoredState, useStoredSelector, useStoredState } from './storage/local-store'
import { STORAGE_KEYS, STORAGE_VERSION } from './storage/keys'
import {
  DEFAULT_IMAGE_LOAD_MODES,
  DEFAULT_IMAGE_SIZES,
  DEFAULT_IMAGE_SOURCES,
  IMAGE_SCENES,
  type ImageScene,
  type ImageSourceScene
} from './image-loading/scenes'
import { TMDB_POSTER_SIZES, type TmdbPosterSize } from './tmdb'
import type { ImageLoadMode, ImageSource } from './image-loading/types'
import { DEFAULT_PROFILE_SOURCES, FILM_PROFILE_SCENES } from './film-profile/options'
import { DEFAULT_MODEL, resolveModelId } from './models'
import type { FilmProfileScene, FilmProfileSource } from './film-profile/types'
import {
  CARD_ELEMENTS,
  CARD_SCENES,
  DEFAULT_CARD_ELEMENTS,
  DEFAULT_CARD_SCENE_SETTINGS,
  type CardElementsSettings,
  type CardElementKey,
  type CardScene,
  type CardSceneSettings
} from './card-elements'
import {
  DEFAULT_CARD_LAYOUTS,
  DEFAULT_HOT_SECTION_LAYOUTS,
  HOT_SECTION_KEYS,
  isCardLayout,
  type CardLayout,
  type CardLayouts,
  type HotSectionKey,
  type HotSectionLayouts
} from './card-layout'

export type { ImageSource } from './image-loading/types'

export type ThemePreference = 'dark' | 'light'

/** 每个场景独立的加载策略。 */
export type PosterLoadModes = Record<ImageScene, ImageLoadMode>

/** 影片详情与相似推荐各自独立的图源。 */
export type PosterImageSources = Record<ImageSourceScene, ImageSource>

/** 影片详情与相似推荐各自独立的目标大图尺寸档位。 */
export type PosterImageSizes = Record<ImageSourceScene, TmdbPosterSize>

/** 各场景影片信息的数据来源：默认采集站，可切 TMDB。 */
export type FilmProfileSources = Record<FilmProfileScene, FilmProfileSource>

/** 海报设置结构版本：v3 恢复详情 / 相似各自独立的图源与加载方式；v4 相似推荐默认改用 TMDB 图。 */
const POSTER_SETTINGS_REVISION = 4

export interface Preferences {
  theme: ThemePreference
  /** 断点续播开关：只影响是否自动跳转，历史照常记录。 */
  resume: boolean
  /** 自动播放下一集：当前集播完自动切到下一集。 */
  autoplayNext: boolean
  /** 短剧模式：当前只记录开关，播放行为待接入。 */
  shortDrama: boolean
  /** 各场景独立的海报图源，默认采集站图床。 */
  posterImageSources: PosterImageSources
  /** 各场景独立的海报加载方式。 */
  posterLoadModes: PosterLoadModes
  /** 各场景独立的目标大图尺寸档位。 */
  posterImageSizes: PosterImageSizes
  /** 各场景影片信息的数据来源，默认采集站。 */
  filmProfileSources: FilmProfileSources
  /** 各场景卡片的元素开关，默认全开。 */
  cardElements: CardElementsSettings
  /** 各场景卡片的布局：grid 原网格 / list 横屏单列，默认 grid。 */
  cardLayouts: CardLayouts
  /** 首页四个榜单各自的卡片布局：每个榜单独立，默认 grid。 */
  hotSectionLayouts: HotSectionLayouts
  /** 弱查询兜底使用的 AI 模型 id（只存 id，地址/密钥在服务端） */
  aiModel: string
  posterSettingsRevision: number
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  resume: true,
  autoplayNext: false,
  shortDrama: false,
  posterImageSources: { ...DEFAULT_IMAGE_SOURCES },
  posterLoadModes: { ...DEFAULT_IMAGE_LOAD_MODES },
  posterImageSizes: { ...DEFAULT_IMAGE_SIZES },
  filmProfileSources: { ...DEFAULT_PROFILE_SOURCES },
  cardElements: DEFAULT_CARD_ELEMENTS,
  cardLayouts: DEFAULT_CARD_LAYOUTS,
  hotSectionLayouts: DEFAULT_HOT_SECTION_LAYOUTS,
  aiModel: DEFAULT_MODEL,
  posterSettingsRevision: POSTER_SETTINGS_REVISION
}

const validSource = (value: unknown): ImageSource | undefined =>
  value === 'vod' || value === 'tmdb' ? value : undefined

const validMode = (value: unknown): ImageLoadMode | undefined =>
  value === 'progressive' || value === 'direct' ? value : undefined

const validSize = (value: unknown): TmdbPosterSize | undefined =>
  TMDB_POSTER_SIZES.find(size => size === value)

function sanitizeImageSources(raw: Record<string, unknown>): PosterImageSources {
  const stored =
    raw.posterImageSources && typeof raw.posterImageSources === 'object'
      ? (raw.posterImageSources as Record<string, unknown>)
      : {}
  const shared = validSource(raw.posterImageSource)
  return {
    hot: validSource(stored.hot) ?? shared ?? DEFAULT_IMAGE_SOURCES.hot,
    detail:
      validSource(stored.detail) ??
      shared ??
      validSource(raw.detailImageSource) ??
      DEFAULT_IMAGE_SOURCES.detail,
    similar:
      validSource(stored.similar) ??
      shared ??
      validSource(raw.similarImageSource) ??
      DEFAULT_IMAGE_SOURCES.similar,
    search: validSource(stored.search) ?? shared ?? DEFAULT_IMAGE_SOURCES.search,
    gems: validSource(stored.gems) ?? DEFAULT_IMAGE_SOURCES.gems
  }
}

function sanitizeLoadModes(raw: Record<string, unknown>): PosterLoadModes {
  const modes = { ...DEFAULT_IMAGE_LOAD_MODES }
  const stored =
    raw.posterLoadModes && typeof raw.posterLoadModes === 'object'
      ? (raw.posterLoadModes as Record<string, unknown>)
      : {}
  const legacyShared = validMode(stored.poster)
  for (const scene of IMAGE_SCENES) {
    const mode =
      validMode(stored[scene.id]) ??
      (scene.id === 'detail' || scene.id === 'similar' ? legacyShared : undefined)
    if (mode) modes[scene.id] = mode
  }
  return modes
}

function sanitizeProfileSources(raw: Record<string, unknown>): FilmProfileSources {
  const stored =
    raw.filmProfileSources && typeof raw.filmProfileSources === 'object'
      ? (raw.filmProfileSources as Record<string, unknown>)
      : {}
  const next = { ...DEFAULT_PROFILE_SOURCES }
  for (const scene of FILM_PROFILE_SCENES) {
    const value = stored[scene]
    if (value === 'vod' || value === 'tmdb') next[scene] = value
  }
  return next
}

function sanitizeImageSizes(raw: Record<string, unknown>): PosterImageSizes {
  const stored =
    raw.posterImageSizes && typeof raw.posterImageSizes === 'object'
      ? (raw.posterImageSizes as Record<string, unknown>)
      : {}
  return {
    hot: validSize(stored.hot) ?? DEFAULT_IMAGE_SIZES.hot,
    detail: validSize(stored.detail) ?? DEFAULT_IMAGE_SIZES.detail,
    similar: validSize(stored.similar) ?? DEFAULT_IMAGE_SIZES.similar,
    search: validSize(stored.search) ?? DEFAULT_IMAGE_SIZES.search,
    gems: validSize(stored.gems) ?? DEFAULT_IMAGE_SIZES.gems
  }
}

/** 只接受布尔值，缺字段回落到该场景默认（全开）。 */
function sanitizeCardElements(raw: Record<string, unknown>): CardElementsSettings {
  const stored =
    raw.cardElements && typeof raw.cardElements === 'object'
      ? (raw.cardElements as Record<string, unknown>)
      : {}
  const next = {} as CardElementsSettings
  for (const scene of CARD_SCENES) {
    const sceneRaw = stored[scene.id]
    const sceneStored =
      sceneRaw && typeof sceneRaw === 'object' ? (sceneRaw as Record<string, unknown>) : {}
    const settings = { ...DEFAULT_CARD_SCENE_SETTINGS }
    for (const element of CARD_ELEMENTS) {
      const value = sceneStored[element.key]
      if (typeof value === 'boolean') settings[element.key] = value
    }
    next[scene.id] = settings
  }
  return next
}

/** 只接受合法布局值，缺字段回落到该场景默认（grid）。 */
function sanitizeCardLayouts(raw: Record<string, unknown>): CardLayouts {
  const stored =
    raw.cardLayouts && typeof raw.cardLayouts === 'object'
      ? (raw.cardLayouts as Record<string, unknown>)
      : {}
  const next = { ...DEFAULT_CARD_LAYOUTS }
  for (const scene of CARD_SCENES) {
    const value = stored[scene.id]
    if (isCardLayout(value)) next[scene.id] = value
  }
  return next
}

/**
 * 首页四个榜单的布局：只认合法值；旧版本只有一个全局 cardLayouts.hot，
 * 缺字段时用它当初始值，升级后保持用户原来的观感。
 */
function sanitizeHotSectionLayouts(raw: Record<string, unknown>, legacyHot: CardLayout): HotSectionLayouts {
  const stored =
    raw.hotSectionLayouts && typeof raw.hotSectionLayouts === 'object'
      ? (raw.hotSectionLayouts as Record<string, unknown>)
      : {}
  const next = { ...DEFAULT_HOT_SECTION_LAYOUTS }
  for (const key of HOT_SECTION_KEYS) {
    const value = stored[key]
    next[key] = isCardLayout(value) ? value : legacyHot
  }
  return next
}

function sanitizePreferences(value: unknown): Preferences | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  // v2 曾把详情/相似合并成一套设置；v3 恢复独立控制；v4 相似推荐默认用 TMDB 图。
  const revision = typeof raw.posterSettingsRevision === 'number' ? raw.posterSettingsRevision : 0
  const keepLoadModes = revision >= 2
  const sources = sanitizeImageSources(raw)
  // 相似推荐的封面本就由 TMDB 列表响应带回，默认不再为一张图去查采集站。
  if (revision < POSTER_SETTINGS_REVISION) sources.similar = 'tmdb'
  const cardLayouts = sanitizeCardLayouts(raw)
  return {
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : DEFAULT_PREFERENCES.theme,
    resume: typeof raw.resume === 'boolean' ? raw.resume : DEFAULT_PREFERENCES.resume,
    autoplayNext:
      typeof raw.autoplayNext === 'boolean' ? raw.autoplayNext : DEFAULT_PREFERENCES.autoplayNext,
    shortDrama:
      typeof raw.shortDrama === 'boolean' ? raw.shortDrama : DEFAULT_PREFERENCES.shortDrama,
    posterImageSources: sources,
    // 更早版本默认「先小图后大图」，升级时重置一次为新默认「直接出大图」。
    posterLoadModes: keepLoadModes ? sanitizeLoadModes(raw) : { ...DEFAULT_IMAGE_LOAD_MODES },
    posterImageSizes: sanitizeImageSizes(raw),
    filmProfileSources: sanitizeProfileSources(raw),
    cardElements: sanitizeCardElements(raw),
    cardLayouts,
    hotSectionLayouts: sanitizeHotSectionLayouts(raw, cardLayouts.hot),
    // 兼容老字段名 model；非法/缺失一律回落默认 GLM-4-Flash
    aiModel: resolveModelId(raw.aiModel ?? raw.model),
    posterSettingsRevision: POSTER_SETTINGS_REVISION
  }
}

export const preferencesStore = createStoredState<Preferences>({
  key: STORAGE_KEYS.preferences,
  version: STORAGE_VERSION,
  fallback: DEFAULT_PREFERENCES,
  sanitize: sanitizePreferences
})

/**
 * 云端回填设置。
 *
 * 设置是「整体一份」的语义（不像历史能逐条合并），所以远端更新时整份采用；
 * 但必须先过 sanitizePreferences——它负责补齐缺失字段、丢弃非法枚举值，
 * 并把旧 posterSettingsRevision 的结构升级成当前形态，避免远端旧数据把本机设置打花。
 */
export function applyRemotePreferences(value: unknown): void {
  const safe = sanitizePreferences(value)
  if (!safe) return
  preferencesStore.set(() => safe)
}

export function setTheme(theme: ThemePreference): void {
  preferencesStore.set(prev => (prev.theme === theme ? prev : { ...prev, theme }))
}

export function setResume(enabled: boolean): void {
  preferencesStore.set(prev => (prev.resume === enabled ? prev : { ...prev, resume: enabled }))
}

export function setAutoplayNext(enabled: boolean): void {
  preferencesStore.set(prev => (prev.autoplayNext === enabled ? prev : { ...prev, autoplayNext: enabled }))
}

export function setShortDrama(enabled: boolean): void {
  preferencesStore.set(prev => (prev.shortDrama === enabled ? prev : { ...prev, shortDrama: enabled }))
}

/** 切换 AI 搜索模型：只改 id，非法值回落默认模型。 */
export function setAiModel(model: string): void {
  const next = resolveModelId(model)
  preferencesStore.set(prev => (prev.aiModel === next ? prev : { ...prev, aiModel: next }))
}

export function setPosterImageSource(scene: ImageSourceScene, source: ImageSource): void {
  preferencesStore.set(prev =>
    prev.posterImageSources[scene] === source
      ? prev
      : { ...prev, posterImageSources: { ...prev.posterImageSources, [scene]: source } }
  )
}

export function setPosterLoadMode(scene: ImageScene, mode: ImageLoadMode): void {
  preferencesStore.set(prev =>
    prev.posterLoadModes[scene] === mode
      ? prev
      : { ...prev, posterLoadModes: { ...prev.posterLoadModes, [scene]: mode } }
  )
}

export function setPosterImageSize(scene: ImageSourceScene, size: TmdbPosterSize): void {
  preferencesStore.set(prev =>
    prev.posterImageSizes[scene] === size
      ? prev
      : { ...prev, posterImageSizes: { ...prev.posterImageSizes, [scene]: size } }
  )
}

export function setFilmProfileSource(scene: FilmProfileScene, source: FilmProfileSource): void {
  preferencesStore.set(prev =>
    prev.filmProfileSources[scene] === source
      ? prev
      : { ...prev, filmProfileSources: { ...prev.filmProfileSources, [scene]: source } }
  )
}

export function setCardElement(scene: CardScene, key: CardElementKey, enabled: boolean): void {
  preferencesStore.set(prev => {
    if (prev.cardElements[scene][key] === enabled) return prev
    return {
      ...prev,
      cardElements: {
        ...prev.cardElements,
        [scene]: { ...prev.cardElements[scene], [key]: enabled }
      }
    }
  })
}

export function setCardLayout(scene: CardScene, layout: CardLayout): void {
  preferencesStore.set(prev =>
    prev.cardLayouts[scene] === layout
      ? prev
      : { ...prev, cardLayouts: { ...prev.cardLayouts, [scene]: layout } }
  )
}

/** 只改首页某一个榜单的卡片布局，同页其它榜单不受影响。 */
export function setHotSectionLayout(section: HotSectionKey, layout: CardLayout): void {
  preferencesStore.set(prev =>
    prev.hotSectionLayouts[section] === layout
      ? prev
      : { ...prev, hotSectionLayouts: { ...prev.hotSectionLayouts, [section]: layout } }
  )
}

export function resetPreferences(): void {
  preferencesStore.reset()
}

export function usePreferences(): Preferences {
  return useStoredState(preferencesStore)
}

/**
 * 只订阅单个场景的卡片元素开关。
 * 主题、图源等其它偏好变化不会触发卡片重渲染；返回引用稳定，可直接喂给 memo 组件。
 */
export function useCardSettings(scene: CardScene): CardSceneSettings {
  const selector = useCallback((state: Preferences) => state.cardElements[scene], [scene])
  return useStoredSelector(preferencesStore, selector)
}

/** 只订阅单个场景的卡片布局；其它场景或偏好变化不会触发重渲染。 */
export function useCardLayout(scene: CardScene): CardLayout {
  const selector = useCallback((state: Preferences) => state.cardLayouts[scene], [scene])
  return useStoredSelector(preferencesStore, selector)
}

/** 只订阅首页某一个榜单的卡片布局；同页其它榜单或偏好变化不会触发重渲染。 */
export function useHotSectionLayout(section: HotSectionKey): CardLayout {
  const selector = useCallback((state: Preferences) => state.hotSectionLayouts[section], [section])
  return useStoredSelector(preferencesStore, selector)
}
