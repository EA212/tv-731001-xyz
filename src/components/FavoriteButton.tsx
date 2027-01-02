'use client'

import { Check, Heart } from 'lucide-react'
import { pushHistory } from '../lib/history/sync'
import { syncSnapshot, toggleFavorite, useIsFavorited, type WatchContext } from '../lib/watch-history'

/**
 * 从详情页工具条原样抽出的收藏按钮：沿用原有 .fav-btn 样式与 toggleFavorite 写入逻辑，
 * 供详情工具条和放大层影片信息共用，不新增样式或第二套收藏逻辑。
 */
export function FavoriteButton({ context }: { context: WatchContext }) {
  // 影片按片名认收藏，演员按 personId 认收藏（上下文自带 kind / personId）
  const favorited = useIsFavorited(context)

  const handleClick = () => {
    toggleFavorite(context)
    pushHistory(syncSnapshot())
  }

  return (
    <button
      type="button"
      className="tool-icon-btn fav-btn"
      data-on={favorited ? '' : undefined}
      aria-pressed={favorited}
      aria-label={favorited ? '取消收藏' : '收藏'}
      onClick={handleClick}
    >
      <span className="fav-icon" aria-hidden>
        <Heart className="fav-heart" fill={favorited ? 'currentColor' : 'none'} />
        {favorited && <Check className="fav-check" strokeWidth={3.4} />}
      </span>
    </button>
  )
}
