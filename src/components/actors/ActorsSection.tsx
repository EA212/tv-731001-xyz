'use client'

/**
 * 机佬演员（Layer 3 场景外壳）：机佬片库的第三栏，与机佬片库 / 机佬影展并列，由片库外层旋钮拨挡进入。
 * 不新增页面、不新增浮层、不新增滚动容器：滚动、旋钮、下拉回首页、滚动位置记忆都继承片库层。
 * 页面要素：刊头 + 页内搜索 → 今日寿星 → 热度榜 TOP 10 → 按地区探索 → 吸顶筛选 + 名册网格（分页 24）→ 人物档案浮层。
 * 状态全部受控于 URL（client.tsx 单点写入）：aq / adept / ac / asort / aid。
 */
import { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import { nextCardLayout, type CardLayout } from '../../lib/card-layout'
import type { ActorDept, ActorQuery } from '../../lib/actors/query'
import {
  actorAt,
  countryIdxOfCode,
  filterActorRows,
  rowOfId,
  type ActorItem,
  type ActorRoster,
  type ActorSort
} from '../../lib/actors/roster'
import { countryLabel } from '../../lib/actors/format'
import { useActorRoster, useAliasIndex } from '../../lib/actors/use-actors'
import { StateBox } from '../ui/StateBox'
import ui from '../ui/ui.module.css'
import { ActorCard } from './ActorCard'
import { ActorFilterBar } from './ActorFilterBar'
import { ActorProfileSheet } from './ActorProfileSheet'
import { RegionChips } from './RegionChips'
import { TodayRail } from './TodayRail'
import { TopPeopleList } from './TopPeopleList'
import s from './actors.module.css'

const PAGE = 24
const TOP_N = 10
const RAIL_N = 12
/** 寿星只取「高」热度档以上；当天够 4 位才成一条轨道，否则整块隐藏（不硬凑）。 */
const TODAY_TIER_MIN = 5
const TODAY_MIN_COUNT = 4
const EMPTY_ROWS = new Int32Array(0)

const SORT_LABEL: Record<ActorSort, string> = { heat: '按热度', name: '按姓名', year: '按出生年' }
const DEPT_SUMMARY: Record<ActorDept, string> = {
  '': '全部影人',
  acting: '演员',
  directing: '导演',
  writing: '编剧',
  crew: '幕后'
}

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

/** 今日寿星：按热度序扫一遍，取当天生日的在世影人（core 的生日 / 忌日列，零额外字节）。 */
function pickToday(roster: ActorRoster, today: Date): Int32Array {
  const m = today.getMonth() + 1
  const d = today.getDate()
  const out: number[] = []
  for (let i = 0; i < roster.heat.length && out.length < RAIL_N; i++) {
    const row = roster.heat[i]
    if (roster.popTier[row] < TODAY_TIER_MIN) break
    if (roster.ddYear[row] === 0 && roster.bdMonth[row] === m && roster.bdDay[row] === d) out.push(row)
  }
  return out.length >= TODAY_MIN_COUNT ? Int32Array.from(out) : EMPTY_ROWS
}

function SkeletonGrid() {
  return (
    <>
      <section className={s.section} aria-hidden>
        <div className={ui.blockHead}>
          <span className={`${ui.skel} ${s.skelChip}`} style={{ width: 108, height: 18, borderRadius: 4 }} />
        </div>
        <div className={s.rail}>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className={s.skelRailItem}>
              <span className={`${ui.skel} ${s.skelTile}`} />
              <span className={`${ui.skel} ${s.skelName}`} />
              <span className={`${ui.skel} ${s.skelMeta}`} />
            </div>
          ))}
        </div>
      </section>
      <div className={ui.grid} data-layout="grid" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className={s.skelCard}>
            <span className={`${ui.skel} ${s.skelTile}`} />
            <span className={`${ui.skel} ${s.skelName}`} />
            <span className={`${ui.skel} ${s.skelMeta}`} />
          </div>
        ))}
      </div>
    </>
  )
}

export function ActorsSection({ query, onQuery, onOpenProfile, onCloseProfile, onTotal }: Props) {
  const { roster, status, error, generatedAt, retry } = useActorRoster()
  const [layout, setLayout] = useState<CardLayout>('grid')
  const [focused, setFocused] = useState(false)
  const [term, setTerm] = useState(query.q)
  const [limit, setLimit] = useState(PAGE)
  /** 进入栏目时定格「今天」：同一次浏览里寿星与年龄不随渲染漂移。 */
  const today = useMemo(() => new Date(), [])

  // 输入框本地受控 + 140ms 防抖写回 URL，避免每个字符都压一条历史 / 触发整页重渲染
  useEffect(() => {
    setTerm(query.q)
  }, [query.q])
  useEffect(() => {
    if (term === query.q) return
    const timer = window.setTimeout(() => onQuery({ q: term.trim() }), 140)
    return () => window.clearTimeout(timer)
  }, [term, query.q, onQuery])

  useEffect(() => {
    if (roster) onTotal?.(roster.n)
  }, [roster, onTotal])

  useEffect(() => {
    setLimit(PAGE)
  }, [query.q, query.dept, query.country, query.sort, roster])

  const searching = query.q.length > 0
  // 首次聚焦或开始检索就预取别名索引（1.04MB，只取一次）；未就绪时先按姓名搜的部分由界面提示兜住
  const alias = useAliasIndex(roster, searching || focused)

  const countryIdx = useMemo(
    () => (roster ? countryIdxOfCode(roster, query.country) : 0),
    [roster, query.country]
  )
  const countryCode = roster && countryIdx > 0 ? roster.meta.countries[countryIdx] ?? '' : ''

  const rows = useMemo(() => {
    if (!roster) return EMPTY_ROWS
    if (searching && !alias.index) return EMPTY_ROWS
    return filterActorRows(roster, {
      dept: query.dept,
      countryIdx,
      q: query.q,
      index: alias.index,
      sort: query.sort
    })
  }, [roster, query.dept, countryIdx, query.q, query.sort, alias.index, searching])

  const visible = useMemo<ActorItem[]>(() => {
    if (!roster) return []
    const end = Math.min(limit, rows.length)
    const out: ActorItem[] = new Array(end)
    for (let i = 0; i < end; i++) out[i] = actorAt(roster, rows[i])
    return out
  }, [roster, rows, limit])

  const todayItems = useMemo<ActorItem[]>(() => {
    if (!roster || searching) return []
    const picked = pickToday(roster, today)
    return Array.from(picked, r => actorAt(roster, r))
  }, [roster, searching, today])

  const topItems = useMemo<ActorItem[]>(() => {
    if (!roster) return []
    return Array.from(roster.heat.subarray(0, Math.min(TOP_N, roster.n)), r => actorAt(roster, r))
  }, [roster])

  const profileRow = roster && query.aid > 0 ? rowOfId(roster, query.aid) : -1
  // URL 里带了一个已不存在的 person_id：静默清掉，不弹空档案
  useEffect(() => {
    if (roster && query.aid > 0 && profileRow < 0) onCloseProfile()
  }, [roster, query.aid, profileRow, onCloseProfile])

  const summary = [DEPT_SUMMARY[query.dept], countryCode ? countryLabel(countryCode) : '全部地区', SORT_LABEL[query.sort]].join(' · ')
  const aliasLoading = alias.loading && !alias.index
  const aliasError = !!alias.error && !alias.index

  let searchNote = ''
  if (searching && aliasLoading) searchNote = '正在载入别名索引，马上就好…'
  else if (searching && alias.index) searchNote = `姓名与别名一起搜 · 找到 ${rows.length.toLocaleString()} 位`
  else if (searching && aliasError) searchNote = '别名索引没载入，点此重试'
  else if (focused && aliasLoading) searchNote = '正在准备姓名 / 别名索引…'

  return (
    <div className={s.actors} data-testid="actors-section">
      <header className={s.masthead}>
        <div className={s.kickerRow}>
          <span className={s.kicker}>PEOPLE{roster ? ` · ${roster.n.toLocaleString()} 位影人` : ' · 影人档'}</span>
          {generatedAt ? <span className={s.counter}>第 3 栏 · 更新于 {generatedAt.slice(0, 10)}</span> : null}
        </div>
        <h2 className={s.mastheadTitle}>机佬演员</h2>
        <p className={s.lede}>按热度、地区与生日，翻一翻 11 万位影人的档案。没有照片，每人一枚字像。</p>

        <div className={s.search}>
          <Search className={s.searchIcon} aria-hidden />
          <input
            className={s.searchInput}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={term}
            placeholder="搜索姓名或别名，如 巩俐 / Tom Hanks"
            aria-label="搜索影人姓名或别名"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={e => setTerm(e.target.value)}
            onFocus={() => setFocused(true)}
          />
          {term ? (
            <button
              type="button"
              className={s.searchClear}
              aria-label="清空搜索"
              onClick={() => {
                setTerm('')
                onQuery({ q: '' })
              }}
            >
              <X className="w-4 h-4" aria-hidden />
            </button>
          ) : null}
        </div>
        <div className={s.searchNote} role="status" aria-live="polite">
          {searchNote}
          {searching && aliasError ? (
            <button type="button" onClick={alias.ensure}>
              重试
            </button>
          ) : null}
        </div>
      </header>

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
          {!searching ? (
            <>
              <TodayRail items={todayItems} roster={roster} today={today} onOpen={onOpenProfile} />
              <TopPeopleList items={topItems} roster={roster} onOpen={onOpenProfile} />
              <RegionChips
                roster={roster}
                activeCode={countryCode}
                onPick={code => onQuery({ country: code })}
              />
            </>
          ) : null}

          <div className={s.section}>
            <ActorFilterBar
              dept={query.dept}
              sort={query.sort}
              summary={summary}
              note={roster ? `${rows.length.toLocaleString()} 位` : ''}
              layout={layout}
              onDept={dept => onQuery({ dept })}
              onSort={sort => onQuery({ sort })}
              onToggleLayout={() => setLayout(prev => nextCardLayout(prev))}
            />
          </div>

          {searching && aliasError ? (
            <StateBox
              title="搜索暂时不可用"
              text="姓名 / 别名索引没载入，可能是网络不稳定。"
              onRetry={alias.ensure}
              retryLabel="重新载入"
            />
          ) : searching && aliasLoading ? (
            <div className={ui.grid} aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className={s.skelCard}>
                  <span className={`${ui.skel} ${s.skelTile}`} />
                  <span className={`${ui.skel} ${s.skelName}`} />
                  <span className={`${ui.skel} ${s.skelMeta}`} />
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            <StateBox
              title={searching ? '没有找到这位影人' : '这个条件下暂时没有影人'}
              text={
                searching
                  ? '换个关键词试试：英文名、中文名或常用别名都可以。'
                  : '换个职业或地区再看看。'
              }
            />
          ) : (
            <>
              <div className={ui.grid} data-layout={layout} data-testid="actors-grid">
                {visible.map(item => (
                  <ActorCard
                    key={item.id}
                    item={item}
                    roster={roster}
                    layout={layout}
                    onOpen={onOpenProfile}
                  />
                ))}
              </div>
              {rows.length > visible.length ? (
                <div className={ui.moreRow}>
                  <button
                    type="button"
                    className={ui.more}
                    onClick={() => setLimit(n => n + PAGE)}
                  >
                    加载更多（显示 {visible.length.toLocaleString()}/{rows.length.toLocaleString()}）
                  </button>
                </div>
              ) : null}
            </>
          )}

          {profileRow >= 0 && query.aid > 0 ? (
            <ActorProfileSheet roster={roster} row={profileRow} onClose={onCloseProfile} />
          ) : null}
        </>
      )}
    </div>
  )
}
