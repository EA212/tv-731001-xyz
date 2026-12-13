'use client'

import { History, Search, X } from 'lucide-react'
import { clearSearchHistory, removeSearch, useSearchHistory } from '../../lib/search-history'
import { formatRelativeTime } from '../../lib/format'

interface SearchHistoryPanelProps {
  onSelect: (term: string) => void
}

/** 搜索记录：纯本地、7 天过期，点一条即重新搜索。 */
export function SearchHistoryPanel({ onSelect }: SearchHistoryPanelProps) {
  const entries = useSearchHistory()

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title-lg">搜索记录</div>
      </div>

      {entries.length > 0 ? (
        <>
          <ul className="history-list">
            {entries.map(entry => (
              <li key={entry.term.toLowerCase()} className="history-item">
                <button
                  type="button"
                  className="history-main"
                  data-autofocus={entry === entries[0] ? '' : undefined}
                  onClick={() => onSelect(entry.term)}
                >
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
          <History className="w-4 h-4" aria-hidden />
          暂无搜索记录
        </p>
      )}
    </div>
  )
}
