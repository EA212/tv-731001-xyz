/* eslint-disable @next/next/no-img-element */
'use client'

import { Clock3, Film, X } from 'lucide-react'
import { clearHistory, removeEntry, useWatchHistory } from '../../lib/watch-history'
import type { WatchEntry } from '../../lib/watch-history'
import { setResume, usePreferences } from '../../lib/prefs'
import { useUid } from '../../lib/identity'
import { IdentityField } from './IdentityField'
import { formatRelativeTime } from '../../lib/format'

interface WatchHistoryPanelProps {
  onOpen: (entry: WatchEntry) => void
}

export function WatchHistoryPanel({ onOpen }: WatchHistoryPanelProps) {
  const entries = useWatchHistory()
  const preferences = usePreferences()
  const uid = useUid()

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title-lg">
          我的观看
          {entries.length > 0 && <span className="panel-count">{entries.length}</span>}
        </div>
        <label className="switch">
          <input
            type="checkbox"
            data-autofocus=""
            checked={preferences.resume}
            onChange={event => setResume(event.target.checked)}
          />
          <span className="switch-track" aria-hidden />
          <span>断点续播</span>
        </label>
      </div>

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
    </div>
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
