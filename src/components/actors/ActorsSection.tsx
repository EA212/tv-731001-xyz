'use client'

/**
 * 机佬演员（Layer 3 场景外壳）：机佬片库的第三栏，与机佬片库 / 机佬影展并列，由片库外层旋钮拨挡进入。
 * 版式对齐机佬片库：吸顶筛选栏（Layer 2 筛选框架）+ 集合网格（Layer 2 .grid）+ 横屏列表；
 * 滚动、旋钮、下拉回首页、滚动位置记忆都继承片库层，不另起页面 / 浮层 / 滚动容器。
 * 搜索走筛选栏布局切换左侧的放大镜 → ActorSearchLayer（复用 Layer 2 SearchLayer 外壳，搜索对象 = 演员）。
 * 静态数据包（core + names）只作首屏与备份；每张卡进入视口后按 person_id 走 TMDB 统一通道替换照片与信息。
 * 状态全部受控于 URL（client.tsx 单点写入）：aq / adept / aadult / aheat / aage / agender / ac / ax / asort / adir / aid / as。
 */
import { useEffect, useMemo, useState } from 'react'
import { nextCardLayout, type CardLayout } from '../../lib/card-layout'
import type { ActorQuery } from '../../lib/actors/query'
import { actorAt, filterActorRows, rowOfId, type ActorItem } from '../../lib/actors/roster'
import { useActorRoster, useAliasIndex } from '../../lib/actors/use-actors'
import { FilmCard } from '../film-card/FilmCard'
import { StateBox } from '../ui/StateBox'
import ui from '../ui/ui.module.css'
import { ActorCard } from './ActorCard'
import { ActorFilterBar } from './ActorFilterBar'
import { ActorSearchLayer } from './ActorSearchLayer'
import { ActorZoom } from './ActorZoom'
import s from './actors.module.css'

const PAGE = 24
const SKELETON_COUNT = 12
const EMPTY_ROWS = new Int32Array(0)

interface Props {
  query: ActorQuery
  onQuery: (patch: Partial<ActorQuery>) => void
  /** 打开档案（写 aid 进 URL） */
  onOpenProfile: (id: number) => void
  /** 关闭档案（退历史 / 删 aid） */
  onCloseProfile: () => void
  /** 名册就绪后上报总人数（片库底栏右侧「共 N 人」） */
  onTotal?: (total: number) => void
}

/** 首屏骨架：直接复用 FilmCard loading 骨架（与片库同款），加载完成不跳动。 */
function SkeletonGrid() {
  return (
    <div className={ui.grid} data-layout="grid" aria-hidden>
      {Array.from({ length: SKELETON_COUNT }, (_, i) => (
        <FilmCard key={i} variant="actors" title="" loading />
      ))}
    </div>
  )
}

export function ActorsSection({ query, onQuery, onOpenProfile, onCloseProfile, onTotal }: Props) {
  const { roster, status, error, retry } = useActorRoster()
  const [layout, setLayout] = useState<CardLayout>('grid')
  const [limit, setLimit] = useState(PAGE)
  /** 进入栏目时定格「今天」：同一次浏览里年龄段按同一天算。 */
  const today = useMemo(() => new Date(), [])

  useEffect(() => {
    if (roster) onTotal?.(roster.n)
  }, [roster, onTotal])

  // 任何筛选 / 排序 / 检索条件变化都回到第一页
  useEffect(() => {
    setLimit(PAGE)
  }, [query, roster])

  const searching = query.q.length > 0
  // 开始检索或打开搜索层就预取别名索引（1.04MB，只取一次）
  const alias = useAliasIndex(roster, searching || query.sopen)

  const rows = useMemo(() => {
    if (!roster) return EMPTY_ROWS
    if (searching && !alias.index) return EMPTY_ROWS
    return filterActorRows(
      roster,
      {
        dept: query.dept,
        adult: query.adult,
        heat: query.heat,
        age: query.age,
        gender: query.gender,
        include: query.include,
        exclude: query.exclude,
        q: query.q,
        index: alias.index,
        sort: query.sort,
        dir: query.dir
      },
      today
    )
  }, [roster, query, alias.index, searching, today])

  const visible = useMemo<ActorItem[]>(() => {
    if (!roster) return []
    const end = Math.min(limit, rows.length)
    const out: ActorItem[] = new Array(end)
    for (let i = 0; i < end; i++) out[i] = actorAt(roster, rows[i])
    return out
  }, [roster, rows, limit])

  const profileRow = roster && query.aid > 0 ? rowOfId(roster, query.aid) : -1
  // URL 里带了一个已不存在的 person_id：静默清掉，不弹空档案
  useEffect(() => {
    if (roster && query.aid > 0 && profileRow < 0) onCloseProfile()
  }, [roster, query.aid, profileRow, onCloseProfile])

  const aliasLoading = alias.loading && !alias.index
  const aliasError = !!alias.error && !alias.index

  return (
    <div className={s.actors} data-testid="actors-section">
      {searching ? (
        <div className={s.searchNote} role="status" aria-live="polite">
          <span>
            搜索「{query.q}」· {aliasLoading ? '正在载入别名索引…' : `找到 ${rows.length.toLocaleString()} 位`}
          </span>
          <button type="button" onClick={() => onQuery({ q: '' })}>清除搜索</button>
        </div>
      ) : null}

      {status === 'loading' ? (
        <SkeletonGrid />
      ) : status === 'error' || !roster ? (
        <StateBox
          title="影人名册没加载下来"
          text={error || '可能是网络不稳定，稍后再试一次。'}
          onRetry={retry}
        />
      ) : (
        <>
          <ActorFilterBar
            query={query}
            roster={roster}
            resultCount={rows.length}
            layout={layout}
            onQuery={onQuery}
            onToggleLayout={() => setLayout(prev => nextCardLayout(prev))}
            onSearch={() => onQuery({ sopen: true })}
          />

          {searching && aliasError ? (
            <StateBox
              title="搜索暂时不可用"
              text="姓名 / 别名索引没载入，可能是网络不稳定。"
              onRetry={alias.ensure}
              retryLabel="重新载入"
            />
          ) : searching && aliasLoading ? (
            <div className={ui.grid} data-layout={layout} aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <FilmCard key={i} variant="actors" title="" loading />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p className={ui.empty}>
              {searching
                ? '没有找到这位影人，换个关键词试试（中文名、英文名或常用别名都可以）'
                : '这个筛选下暂时没有影人，换个条件试试'}
            </p>
          ) : (
            <>
              <div className={ui.grid} data-layout={layout} data-testid="actors-grid">
                {visible.map(item => (
                  <ActorCard key={item.id} item={item} layout={layout} onOpen={onOpenProfile} />
                ))}
              </div>
              {rows.length > visible.length ? (
                <div className={ui.moreRow}>
                  <button type="button" className={ui.more} onClick={() => setLimit(n => n + PAGE)}>
                    加载更多（显示 {visible.length.toLocaleString()}/{rows.length.toLocaleString()}）
                  </button>
                </div>
              ) : null}
            </>
          )}

          <ActorSearchLayer
            open={query.sopen}
            roster={roster}
            query={query}
            rows={rows}
            aliasLoading={aliasLoading}
            aliasError={aliasError}
            onAliasRetry={alias.ensure}
            layout={layout}
            onToggleLayout={() => setLayout(prev => nextCardLayout(prev))}
            onQuery={onQuery}
            onOpenProfile={onOpenProfile}
            onClose={() => onQuery({ sopen: false })}
          />

          {profileRow >= 0 && query.aid > 0 ? (
            <ActorZoom roster={roster} row={profileRow} onClose={onCloseProfile} />
          ) : null}
        </>
      )}
    </div>
  )
}
