/* eslint-disable @next/next/no-img-element */
'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Clock3, Film, Heart, Search, X } from 'lucide-react'
import { clearSearchHistory, removeSearch, useSearchHistory } from '../../lib/search-history'
import type { SearchEntry } from '../../lib/search-history'
import { clearHistory, removeEntry, useWatchHistory } from '../../lib/watch-history'
import type { WatchEntry } from '../../lib/watch-history'
import { clearFavorites, removeFavorite, toggleFavorite, useFavorites } from '../../lib/favorites'
import type { FavoriteEntry } from '../../lib/favorites'
import { queueFavoritesSync, syncFavoritesFromCloud } from '../../lib/favorites/sync'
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
 * 页头（标签与断点续播）固定，只有下面的列表滚动——
 * 记录一多，最常点的"切到收藏"不该被顶出可视区。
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

  // 切到收藏时才拉云端备份：打开「我的」不一定是要看收藏，少打一次接口。
  useEffect(() => {
    if (tab === 'favorites') syncFavoritesFromCloud()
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
        <FavoritesSection onOpen={onOpen} onSelect={onSearchSelect} />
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
  const entries = useWatchHistory()
  const favorites = useFavorites()
  // 一次订阅换成一个集合，避免每行各订一次收藏表。
  const favNames = new Set(favorites.map(item => item.name))

  return entries.length > 0 ? (
    <>
      <ul className="history-list">
        {entries.map(entry => (
          <HistoryRow
            key={entry.id}
            entry={entry}
            favorited={favNames.has(entry.name)}
            onOpen={onOpen}
          />
        ))}
      </ul>
      <div className="panel-footer">
        <button type="button" className="panel-danger" onClick={clearHistory}>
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

/**
 * 收藏只是一组片名，影片信息（封面、线路、进度）从观看记录里取。
 * 同一部片在历史里已有记录，就没有必要为收藏再抓一遍数据。
 */
function FavoritesSection({
  onOpen,
  onSelect
}: {
  onOpen: (entry: WatchEntry) => void
  onSelect: (term: string) => void
}) {
  const entries = useFavorites()
  const history = useWatchHistory()
  const films = new Map(history.map(item => [item.name, item]))

  const clearAll = () => {
    clearFavorites()
    queueFavoritesSync()
  }

  return entries.length > 0 ? (
    <>
      <ul className="history-list">
        {entries.map(entry => (
          <FavoriteRow
            key={entry.name}
            entry={entry}
            film={films.get(entry.name)}
            onOpen={onOpen}
            onSelect={onSelect}
          />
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

function FavoriteRow({
  entry,
  film,
  onOpen,
  onSelect
}: {
  entry: FavoriteEntry
  film?: WatchEntry
  onOpen: (entry: WatchEntry) => void
  onSelect: (term: string) => void
}) {
  // 有观看记录就直接进详情；只有片名（云端回填、历史已清）才退回按名搜索。
  const percent =
    film && film.duration > 0 && !film.completed
      ? Math.min(100, Math.max(1, Math.round((film.position / film.duration) * 100)))
      : 0

  const subtitle = film
    ? film.completed
      ? '已看完'
      : percent > 0
        ? `${film.episodeName} · 已看 ${percent}%`
        : film.episodeName
    : entry.at > 0
      ? formatRelativeTime(entry.at)
      : '云端同步'

  return (
    <li className="history-item">
      <button
        type="button"
        className="history-main"
        onClick={() => (film ? onOpen(film) : onSelect(entry.name))}
      >
        <span className="history-thumb">
          <Film className="history-thumb-fallback" aria-hidden />
          {film?.pic ? (
            <img
              src={film.pic}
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
          {film ? <span className="history-sub">{film.siteName}</span> : null}
        </span>
      </button>
      <button
        type="button"
        className="history-fav"
        data-on
        aria-label={`取消收藏 ${entry.name}`}
        onClick={() => {
          removeFavorite(entry.name)
          queueFavoritesSync()
        }}
      >
        <Heart className="w-4 h-4" fill="currentColor" aria-hidden />
      </button>
    </li>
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

function HistoryRow({
  entry,
  favorited,
  onOpen
}: {
  entry: WatchEntry
  favorited: boolean
  onOpen: (entry: WatchEntry) => void
}) {
  const percent =
    entry.duration > 0 && !entry.completed
      ? Math.min(100, Math.max(1, Math.round((entry.position / entry.duration) * 100)))
      : 0

  const subtitle = entry.completed
    ? '已看完'
    : percent > 0
      ? `${entry.episodeName} · 已看 ${percent}%`
      : entry.episodeName

  return (
    <li className="history-item">
      <button type="button" className="history-main" onClick={() => onOpen(entry)}>
        <span className="history-thumb">
          <Film className="history-thumb-fallback" aria-hidden />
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
            {formatRelativeTime(entry.updatedAt)} · {entry.siteName}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="history-fav"
        data-on={favorited ? '' : undefined}
        aria-pressed={favorited}
        aria-label={favorited ? `取消收藏 ${entry.name}` : `收藏 ${entry.name}`}
        onClick={() => {
          toggleFavorite(entry.name)
          queueFavoritesSync()
        }}
      >
        <Heart className="w-4 h-4" fill={favorited ? 'currentColor' : 'none'} aria-hidden />
      </button>
      <button
        type="button"
        className="history-remove"
        aria-label={`移除 ${entry.name}`}
        onClick={() => removeEntry(entry.id)}
      >
        <X className="w-4 h-4" aria-hidden />
      </button>
    </li>
  )
}
