/* eslint-disable @next/next/no-img-element */
'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Clock3, Film, Heart, Search, UserRound, X } from 'lucide-react'
import { clearSearchHistory, removeSearch, useSearchHistory } from '../../lib/search-history'
import type { SearchEntry } from '../../lib/search-history'
import {
  clearFavorites,
  clearHistory,
  mergeRemote,
  removeEntry,
  syncSnapshot,
  toggleFavorite,
  useFavorites,
  useWatchHistory
} from '../../lib/watch-history'
import type { WatchEntry } from '../../lib/watch-history'
import { pullHistory, pushHistory } from '../../lib/history/sync'
import { setResume, usePreferences } from '../../lib/prefs'
import { formatRelativeTime } from '../../lib/format'

type Tab = 'watch' | 'favorites' | 'search'

const TABS: { id: Tab; label: string }[] = [
  { id: 'watch', label: '历史' },
  { id: 'favorites', label: '收藏' },
  { id: 'search', label: '搜索记录' }
]

const ORDER: Tab[] = TABS.map(item => item.id)

interface PersonalPanelProps {
  onOpen: (entry: WatchEntry) => void
  onSearchSelect: (term: string) => void
}

/**
 * 个人浮层：历史、收藏、搜索记录共用一页，用标题旁的标签切换。
 *
 * 页头（标签与断点续播）和页脚（清空）都固定，只有中间的列表滚动——
 * 记录一多，最常用的「切到收藏」和「清空」都不该被滚出可视区。
 */
export function PersonalPanel({ onOpen, onSearchSelect }: PersonalPanelProps) {
  const [tab, setTab] = useState<Tab>('watch')
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    watch: null,
    favorites: null,
    search: null
  })
  const baseId = useId()
  const preferences = usePreferences()

  // 左右方向键在三个标签间循环，是 tablist 的常规键盘约定。
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.key === 'ArrowRight' ? 1 : -1
    const next = ORDER[(ORDER.indexOf(tab) + step + ORDER.length) % ORDER.length]
    setTab(next)
    tabRefs.current[next]?.focus()
  }

  // 切到收藏时拉一次云端：收藏位就在历史记录里，一次拉取补齐两者。
  useEffect(() => {
    if (tab === 'favorites') void pullHistory().then(mergeRemote)
  }, [tab])

  return (
    <div className="panel">
      <div className="panel-sticky">
        <div className="panel-head">
          <div className="panel-tabs" role="tablist" aria-label="我的">
            {TABS.map(item => {
              const selected = tab === item.id
              return (
                <button
                  key={item.id}
                  ref={node => { tabRefs.current[item.id] = node }}
                  type="button"
                  role="tab"
                  id={`${baseId}-tab-${item.id}`}
                  aria-selected={selected}
                  aria-controls={`${baseId}-pane-${item.id}`}
                  tabIndex={selected ? 0 : -1}
                  data-autofocus={selected ? '' : undefined}
                  className="panel-tab"
                  onClick={() => setTab(item.id)}
                  onKeyDown={onTabKeyDown}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
          {tab === 'watch' && (
            <label className="switch">
              <input
                type="checkbox"
                checked={preferences.resume}
                onChange={event => setResume(event.target.checked)}
              />
              <span className="switch-track" aria-hidden />
              <span>断点续播</span>
            </label>
          )}
        </div>
      </div>

      <div
        role="tabpanel"
        id={`${baseId}-pane-watch`}
        aria-labelledby={`${baseId}-tab-watch`}
        hidden={tab !== 'watch'}
      >
        <WatchSection onOpen={onOpen} />
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-pane-favorites`}
        aria-labelledby={`${baseId}-tab-favorites`}
        hidden={tab !== 'favorites'}
      >
        <FavoritesSection onOpen={onOpen} />
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-pane-search`}
        aria-labelledby={`${baseId}-tab-search`}
        hidden={tab !== 'search'}
      >
        <SearchSection onSelect={onSearchSelect} />
      </div>
    </div>
  )
}

function WatchSection({ onOpen }: { onOpen: (entry: WatchEntry) => void }) {
  // 历史只列影片（演员收藏书签没有观看进度，只出现在收藏页）
  const entries = useWatchHistory().filter(entry => entry.kind !== 'actor')

  const clearAll = () => {
    clearHistory()
    pushHistory(syncSnapshot())
  }

  return entries.length > 0 ? (
    <>
      <ul className="history-list">
        {entries.map(entry => (
          <FilmRow key={entry.id} entry={entry} mode="history" onOpen={onOpen} />
        ))}
      </ul>
      <div className="panel-footer">
        <button type="button" className="panel-danger" onClick={clearAll}>
          清空历史
        </button>
      </div>
    </>
  ) : (
    <p className="panel-empty">
      <Clock3 className="w-4 h-4" aria-hidden />
      暂无观看记录
    </p>
  )
}

/** 收藏就是历史里带标记的那些记录：同一份数据，换一个视角。 */
function FavoritesSection({ onOpen }: { onOpen: (entry: WatchEntry) => void }) {
  const entries = useFavorites()

  const clearAll = () => {
    clearFavorites()
    pushHistory(syncSnapshot())
  }

  return entries.length > 0 ? (
    <>
      <ul className="history-list">
        {entries.map(entry => (
          <FilmRow key={entry.id} entry={entry} mode="favorite" onOpen={onOpen} />
        ))}
      </ul>
      <div className="panel-footer">
        <button type="button" className="panel-danger" onClick={clearAll}>
          清空收藏
        </button>
      </div>
    </>
  ) : (
    <p className="panel-empty">
      <Heart className="w-4 h-4" aria-hidden />
      暂无收藏，在历史或播放页点爱心即可加入
    </p>
  )
}

function SearchSection({ onSelect }: { onSelect: (term: string) => void }) {
  const entries = useSearchHistory()

  return entries.length > 0 ? (
    <>
      <ul className="history-list">
        {entries.map(entry => (
          <SearchRow key={entry.term.toLowerCase()} entry={entry} onSelect={onSelect} />
        ))}
      </ul>
      <div className="panel-footer">
        <button type="button" className="panel-danger" onClick={clearSearchHistory}>
          清空搜索记录
        </button>
      </div>
    </>
  ) : (
    <p className="panel-empty">
      <Search className="w-4 h-4" aria-hidden />
      暂无搜索记录
    </p>
  )
}

function SearchRow({ entry, onSelect }: { entry: SearchEntry; onSelect: (term: string) => void }) {
  return (
    <li className="history-item">
      <button type="button" className="history-main" onClick={() => onSelect(entry.term)}>
        <span className="search-history-icon">
          <Search className="w-4 h-4" aria-hidden />
        </span>
        <span className="history-info">
          <span className="history-name">{entry.term}</span>
          <span className="history-sub">{formatRelativeTime(entry.at)}</span>
        </span>
      </button>
      <button
        type="button"
        className="history-remove"
        aria-label={`删除 ${entry.term}`}
        onClick={() => removeSearch(entry.term)}
      >
        <X className="w-4 h-4" aria-hidden />
      </button>
    </li>
  )
}

/**
 * 历史与收藏共用一行：收藏只是记录上的一个标志位，不另存数据。
 * 收藏视图里爱心本身就是取消按钮，不再重复放一个 ×。
 */
function FilmRow({
  entry,
  mode,
  onOpen
}: {
  entry: WatchEntry
  mode: 'history' | 'favorite'
  onOpen: (entry: WatchEntry) => void
}) {
  const actor = entry.kind === 'actor'
  const percent =
    !actor && entry.duration > 0 && !entry.completed
      ? Math.min(100, Math.max(1, Math.round((entry.position / entry.duration) * 100)))
      : 0

  const subtitle = actor
    ? '影人 · 已收藏'
    : entry.completed
      ? '已看完'
      : percent > 0
        ? `${entry.episodeName} · 已看 ${percent}%`
        : mode === 'favorite'
          ? '已收藏'
          : entry.episodeName

  const toggle = () => {
    toggleFavorite(entry)
    pushHistory(syncSnapshot())
  }

  return (
    <li className="history-item">
      <button type="button" className="history-main" onClick={() => onOpen(entry)}>
        <span className="history-thumb">
          {actor ? (
            <UserRound className="history-thumb-fallback" aria-hidden />
          ) : (
            <Film className="history-thumb-fallback" aria-hidden />
          )}
          {entry.pic ? (
            <img
              src={entry.pic}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={event => { event.currentTarget.style.display = 'none' }}
            />
          ) : null}
          {percent > 0 && (
            <span className="history-thumb-bar">
              <span style={{ width: `${percent}%` }} />
            </span>
          )}
        </span>
        <span className="history-info">
          <span className="history-name">{entry.name}</span>
          <span className="history-sub">{subtitle}</span>
          <span className="history-sub">
            {mode === 'history'
              ? `${formatRelativeTime(entry.updatedAt)} · ${entry.siteName}`
              : entry.siteName || '云端同步'}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="history-fav"
        data-on={entry.fav ? '' : undefined}
        aria-pressed={entry.fav}
        aria-label={entry.fav ? `取消收藏 ${entry.name}` : `收藏 ${entry.name}`}
        onClick={toggle}
      >
        <Heart className="w-4 h-4" fill={entry.fav ? 'currentColor' : 'none'} aria-hidden />
      </button>
      {mode === 'history' && (
        <button
          type="button"
          className="history-remove"
          aria-label={`移除 ${entry.name}`}
          onClick={() => removeEntry(entry.id)}
        >
          <X className="w-4 h-4" aria-hidden />
        </button>
      )}
    </li>
  )
}
