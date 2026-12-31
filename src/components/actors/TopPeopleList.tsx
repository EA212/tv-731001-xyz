'use client'

/** 热度榜 TOP 10（机佬演员 · Layer 3）：描边斜体序号（前三主题红）+ 字像 + 姓名 + 热度条，双列编辑榜单。 */
import { cardMeta } from '../../lib/actors/format'
import type { ActorItem, ActorRoster } from '../../lib/actors/roster'
import { Monogram } from '../ui/Monogram'
import { SectionHead } from '../ui/SectionHead'
import { HeatMeter } from './ActorCard'
import s from './actors.module.css'

export function TopPeopleList({
  items,
  roster,
  onOpen
}: {
  items: ActorItem[]
  roster: ActorRoster
  onOpen: (id: number) => void
}) {
  if (items.length === 0) return null
  return (
    <section className={s.section} data-testid="actors-top" aria-label="热度榜前十">
      <SectionHead title="热度榜 · TOP 10" sub="按 TMDb 热度分档" />
      <ol className={s.topList}>
        {items.map((item, i) => {
          const meta = cardMeta(item.dept, item.bdY, item.ddY)
          return (
            <li key={item.id} className={s.topItem}>
              <button
                type="button"
                className={s.topRow}
                onClick={() => onOpen(item.id)}
                aria-label={`第 ${i + 1} 名，${item.name}，${meta}`}
              >
                <span className={s.rank} data-podium={i < 3 ? 'true' : undefined} aria-hidden>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <Monogram name={item.name} seed={item.id} size="row" />
                <span className={s.topBody}>
                  <span className={s.topName}>{item.name}</span>
                  <span className={s.topMeta}>{meta}</span>
                </span>
                <HeatMeter tier={item.tier} labels={roster.meta.popTiers.labels} />
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
