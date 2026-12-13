/* eslint-disable @next/next/no-img-element */
'use client'

import { useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Clock3, Film, Search, X } from 'lucide-react'
import { clearSearchHistory, removeSearch, useSearchHistory } from '../../lib/search-history'
import type { SearchEntry } from '../../lib/search-history'
import { clearHistory, removeEntry, useWatchHistory } from '../../lib/watch-history'
import type { WatchEntry } from '../../lib/watch-history'
import { setResume, usePreferences } from '../../lib/prefs'
import { useUid } from '../../lib/identity'
import { IdentityField } from './IdentityField'
import { formatRelativeTime } from '../../lib/format'

type Tab = 'watch' | 'search'

const TABS: { id: Tab; label: string }[] = [
  { id: 'watch', label: '我的观看' },
  { id: 'search', label: '搜索记录' }
]

interface PersonalPanelProps {
  onOpen: (entry: WatchEntry) => void
  onSearchSelect: (term: string) => void
}

/** 个人浮层：观看历史与搜索记录共用一页，用标题旁的标签切换。 */
export function PersonalPanel({ onOpen, onSearchSelect }: PersonalPanelProps) {
  const [tab, setTab] = useState<Tab>('watch')
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ watch: null, search: null })
  const baseId = useId()
  const preferences = usePreferences()

  // 左右方向键切换标签，是 tablist 的常规键盘约定。
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next: Tab = tab === 'watch' ? 'search' : 'watch'
    setTab(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="panel">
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
  const uid = useUid()

  return (
    <>
      <IdentityField uid={uid} />
      {entries.length > 0 ? (
        <>
          <ul className="history-list">
            {entries.map(entry => (
              <HistoryRow key={entry.id} entry={entry} onOpen={onOpen} />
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
      )}
    </>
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

function HistoryRow({ entry, onOpen }: { entry: WatchEntry; onOpen: (entry: WatchEntry) => void }) {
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
        className="history-remove"
        aria-label={`移除 ${entry.name}`}
        onClick={() => removeEntry(entry.id)}
      >
        <X className="w-4 h-4" aria-hidden />
      </button>
    </li>
  )
}
