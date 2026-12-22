'use client'

import { useEffect, useState } from 'react'
import { X, Tv, Sparkles, Info, Loader2, Settings } from 'lucide-react'
import type { Episode, Group, Source } from '../../lib/types'
import type { WatchContext } from '../../lib/watch-history'
import { FavoriteButton } from '../FavoriteButton'
import { FilmDetailPanel } from '../FilmDetailPanel'
import { SimilarPanel } from '../SimilarPanel'
import { PopoverMenu } from '../ui/PopoverMenu'
import { PlaybackSettingsPanel } from './PlaybackSettingsPanel'
import s from './detail.module.css'

/** 线路延迟配色：<500ms 绿，<2s 黄，其余红。 */
const latencyClass = (ms: number) => (ms < 500 ? s.dotGreen : ms < 2000 ? s.dotYellow : s.dotRed)

interface Props {
  open: boolean
  group: Group | null
  currentSource?: Source | null
  currentUrl: string
  similarExpanded: boolean
  detailExpanded: boolean
  loadingDetail: boolean
  /** 采集站详情请求在途：影片档案等它回填字段，避免再搜一遍。 */
  vodPending: boolean
  episodeList: Episode[]
  favoriteContext?: WatchContext
  onClose: () => void
  onCast: () => void
  onToggleSimilar: () => void
  onToggleDetail: () => void
  onSwitchSource: (source: Source) => void
  onPlayEpisode: (episode: Episode, index: number) => void
  onSelectSimilar: (name: string) => void
}

/** 播放详情层（Layer 3 场景）：播放器、收藏、相似推荐、影片详情、线路与选集。 */
export function DetailOverlay({
  open,
  group,
  currentSource,
  currentUrl,
  similarExpanded,
  detailExpanded,
  loadingDetail,
  vodPending,
  episodeList,
  favoriteContext,
  onClose,
  onCast,
  onToggleSimilar,
  onToggleDetail,
  onSwitchSource,
  onPlayEpisode,
  onSelectSimilar
}: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false)

  // 关闭详情就收起播放设置，下次打开是干净状态。
  useEffect(() => {
    if (!open) setSettingsOpen(false)
  }, [open])

  return (
    <div className={`${s.overlay} ${open ? s.active : ''}`} aria-hidden={!open}>
      <button type="button" className={s.closeBtn} onClick={onClose} aria-label="关闭">
        <X className="w-6 h-6" />
      </button>

      {group && (
        <div className={s.playerLayout}>
          <div className={s.videoHeader}>
            <div>
              <h1 className={s.videoTitle}>{group.name}</h1>
              <div className={s.videoMeta}>
                正在播放：<strong>{currentSource?.site_name ?? '—'}</strong>
              </div>
            </div>
            <div className={s.videoActions}>
              <button type="button" className={s.btnCast} onClick={onCast}>
                <Tv className="w-4 h-4" /> 一键投屏
              </button>
            </div>
          </div>

          <div className={s.playerBox}>
            <div id="dplayer" />
          </div>

          {/* 线路选择上方：收藏只看图标，颜色与形状同时变化 */}
          <div className={s.detailTools}>
            {favoriteContext && <FavoriteButton context={favoriteContext} />}
            <button
              type="button"
              className={s.btnSimilar}
              data-on={similarExpanded ? '' : undefined}
              aria-expanded={similarExpanded}
              onClick={onToggleSimilar}
            >
              <Sparkles className="w-4 h-4" /> 相似推荐
            </button>
            <button
              type="button"
              className={s.btnSimilar}
              data-on={detailExpanded ? '' : undefined}
              aria-expanded={detailExpanded}
              onClick={onToggleDetail}
            >
              <Info className="w-4 h-4" /> 影片详情
            </button>
            {/* 播放设置：齿轮在行尾，浮层与面板视觉复用首页设置（popover-panel + .panel） */}
            <PopoverMenu
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              label="播放设置"
              icon={Settings}
              rootClassName={s.settingsMenu}
              triggerClassName="tool-icon-btn"
            >
              <PlaybackSettingsPanel />
            </PopoverMenu>
          </div>

          <FilmDetailPanel
            name={group.name}
            open={detailExpanded && open}
            vodFields={group.vod}
            vodPoster={group.pic}
            vodPending={vodPending}
          />
          <SimilarPanel name={group.name} open={similarExpanded && open} onSelect={onSelectSimilar} />

          <div className={s.controlsArea}>
            <div className={s.controlBlock}>
              <div className={s.panelTitle}>切换线路</div>
              {loadingDetail && group.sources.length === 0 ? (
                <div className="loading-row">
                  <Loader2 className="spin" />
                </div>
              ) : group.sources.length === 0 ? (
                <p className="empty-hint">没有匹配到可播放线路，关闭后换一部试试。</p>
              ) : (
                <div className={s.sourceList}>
                  {group.sources.map(source => (
                    <button
                      type="button"
                      key={source.site_key}
                      className={`${s.sourcePill} ${currentSource?.site_key === source.site_key ? s.active : ''}`}
                      onClick={() => onSwitchSource(source)}
                    >
                      <span>{source.site_name}</span>
                      {source.latency != null && (
                        <>
                          <span className={`${s.latencyDot} ${latencyClass(source.latency)}`} />
                          <span className={s.latencyText}>{source.latency}ms</span>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className={s.controlBlock}>
              <div className={s.panelTitle}>选集播放</div>
              {loadingDetail ? (
                <div className="loading-row">
                  <Loader2 className="spin" />
                </div>
              ) : (
                <div className={s.epGrid}>
                  {episodeList.map((ep, i) => (
                    <button
                      type="button"
                      key={`${ep.url}-${i}`}
                      className={`${s.epBtn} ${currentUrl === ep.url ? s.active : ''}`}
                      onClick={() => onPlayEpisode(ep, i)}
                    >
                      {ep.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
