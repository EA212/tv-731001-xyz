'use client'

/**
 * 按地区探索（机佬演员 · Layer 3）：Top 12 地区胶囊（中文名 + 人数）+ 展开更多。
 * 每行国家来自 core 的 pobCountry（每出生地词条 1 字节），不依赖 detail.br，首屏即可用。
 */
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { countryLabel } from '../../lib/actors/format'
import type { ActorRoster } from '../../lib/actors/roster'
import { SectionHead } from '../ui/SectionHead'
import s from './actors.module.css'

const COLLAPSED = 12
const EXPANDED = 36

export function RegionChips({
  roster,
  activeCode,
  onPick
}: {
  roster: ActorRoster
  /** 当前选中的地区（URL 的 ac）；'' = 全部地区 */
  activeCode: string
  onPick: (code: string) => void
}) {
  const [open, setOpen] = useState(false)
  const all = roster.topCountries
  const list = all.slice(0, open ? EXPANDED : COLLAPSED)
  // 选中的地区若排在折叠区之外，补到最前面，保证当前条件始终可见
  const activeIdx = activeCode ? roster.meta.countries.indexOf(activeCode) : 0
  const activeStat = activeIdx > 0 ? all.find(c => c.idx === activeIdx) : undefined
  const shown = activeStat && !list.includes(activeStat) ? [activeStat, ...list] : list
  const canExpand = all.length > COLLAPSED

  return (
    <section className={s.section} data-testid="actors-regions">
      <SectionHead title="按地区探索" sub={`共 ${Math.max(0, roster.meta.countries.length - 1)} 个地区`} />
      <div className={s.chips} role="group" aria-label="按地区筛选">
        <button
          type="button"
          className={s.chip}
          data-active={!activeCode ? 'true' : undefined}
          aria-pressed={!activeCode}
          onClick={() => onPick('')}
        >
          全部地区
          <small>{roster.n.toLocaleString()}</small>
        </button>
        {shown.map(c => {
          const active = c.code === activeCode
          return (
            <button
              key={c.idx}
              type="button"
              className={s.chip}
              data-active={active ? 'true' : undefined}
              aria-pressed={active}
              title={c.code}
              onClick={() => onPick(active ? '' : c.code)}
            >
              {countryLabel(c.code)}
              <small>{c.count.toLocaleString()}</small>
            </button>
          )
        })}
        {canExpand ? (
          <button
            type="button"
            className={`${s.chip} ${s.chipMore}`}
            aria-expanded={open}
            onClick={() => setOpen(v => !v)}
          >
            {open ? '收起' : '更多地区'}
            <ChevronDown aria-hidden />
          </button>
        ) : null}
      </div>
    </section>
  )
}
