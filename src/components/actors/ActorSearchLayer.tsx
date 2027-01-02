'use client'

/**
 * 演员搜索层（机佬演员 · Layer 3）：外壳完全复用 Layer 2 SearchLayer（虚化遮罩 / 吸顶玻璃栏 / 红圆按钮三态 / 最近搜索 / 输入框），
 * 与首页全局搜索（搜索影片）同一套 UI 与交互，只是「搜索对象 = 演员」：
 * 关键词写回演员查询的 aq（URL 唯一状态源），结果直接渲染演员名册的筛选结果（复用 ActorCard / ui.grid / 布局切换 / 别名索引）。
 * 展开态是 URL 的 as=1（与首页搜索层 s=1 同构），关闭只收层、保留关键词，由外层「搜索：「xx」·清除」提示可一键清掉。
 */
import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { CardLayoutToggle } from '../ui/CardLayoutToggle'
import { SearchLayer } from '../ui/SearchLayer'
import { StateBox } from '../ui/StateBox'
import ui from '../ui/ui.module.css'
import { FilmCard } from '../film-card/FilmCard'
import { recordSearch, clearSearchHistory, useSearchHistory } from '../../lib/search-history'
import { actorAt, type ActorRoster } from '../../lib/actors/roster'
import type { ActorQuery } from '../../lib/actors/query'
import type { CardLayout } from '../../lib/card-layout'
import { ActorCard } from './ActorCard'
import s from './actors.module.css'

const PAGE = 24

interface Props {
  open: boolean
  roster: ActorRoster
  query: ActorQuery
  /** 名册筛选结果（与背后网格同一份：含当前筛选条件与别名检索） */
  rows: Int32Array
  aliasLoading: boolean
  aliasError: boolean
  onAliasRetry: () => void
  layout: CardLayout
  onToggleLayout: () => void
  onQuery: (patch: Partial<ActorQuery>) => void
  onOpenProfile: (id: number) => void
  onClose: () => void
}

export function ActorSearchLayer({
  open,
  roster,
  query,
  rows,
  aliasLoading,
  aliasError,
  onAliasRetry,
  layout,
  onToggleLayout,
  onQuery,
  onOpenProfile,
  onClose
}: Props) {
  const [keyword, setKeyword] = useState(query.q)
  const [limit, setLimit] = useState(PAGE)
  const history = useSearchHistory()

  // 打开 / 提交 / 清空或外部改词（URL 的 aq 变化）时同步输入框，并回到第一页
  useEffect(() => {
    if (open) setKeyword(query.q)
  }, [open, query.q])
  useEffect(() => {
    setLimit(PAGE)
  }, [query.q, open])

  const visible = useMemo(() => {
    const end = Math.min(limit, rows.length)
    const out = []
    for (let i = 0; i < end; i++) out.push(actorAt(roster, rows[i]))
    return out
  }, [roster, rows, limit])

  const submit = (value: string) => {
    const kw = value.trim()
    if (!kw) return
    recordSearch(kw)
    onQuery({ q: kw })
  }

  const searching = query.q.length > 0
  const searchingNow = searching && aliasLoading

  const head = (
    <div className="search-result-head">
      <div className="section-header">
        {searchingNow ? (
          <Loader2 className="w-5 h-5 spin" aria-hidden />
        ) : (
          <div className="section-line" />
        )}
        <h2 className="section-title" role="status">
          {searchingNow ? '正在搜索…' : '演员搜索结果'}
        </h2>
        {searching && !searchingNow ? (
          <span className={s.layerNote} role="status">
            姓名与别名一起搜 · 找到 {rows.length.toLocaleString()} 位
          </span>
        ) : null}
      </div>
      <CardLayoutToggle layout={layout} onToggle={onToggleLayout} />
    </div>
  )

  let body
  if (!searching) {
    body = null
  } else if (searchingNow) {
    body = (
      <div className={ui.grid} data-layout={layout} aria-hidden>
        {Array.from({ length: 6 }, (_, i) => (
          <FilmCard key={i} variant="actors" title="" loading />
        ))}
      </div>
    )
  } else if (aliasError) {
    body = (
      <StateBox
        title="搜索暂时不可用"
        text="姓名 / 别名索引没载入，可能是网络不稳定。"
        onRetry={onAliasRetry}
        retryLabel="重新载入"
      />
    )
  } else if (rows.length === 0) {
    body = <p className={ui.empty}>没有找到这位影人，换个关键词试试（中文名、英文名或常用别名都可以）</p>
  } else {
    body = (
      <>
        <div className={ui.grid} data-layout={layout} data-testid="actors-search-grid">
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
    )
  }

  return (
    <SearchLayer
      open={open}
      query={query.q}
      keyword={keyword}
      onKeywordChange={setKeyword}
      onSubmit={submit}
      onClear={() => onQuery({ q: '' })}
      onClose={onClose}
      ariaLabel="搜索演员"
      placeholder="搜索姓名或别名，如 巩俐 / Tom Hanks"
      history={{
        terms: history.map(entry => entry.term),
        onSelect: submit,
        onClear: clearSearchHistory
      }}
      emptyHint="输入姓名或别名开始搜索演员，如 巩俐 / Tom Hanks"
      head={head}
    >
      {body}
    </SearchLayer>
  )
}
