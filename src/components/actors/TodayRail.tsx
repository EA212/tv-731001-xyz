'use client'

/** 今日寿星（机佬演员 · Layer 3）：当天生日的在世影人横滑轨道，只认 core（生日列），零额外流量。 */
import { cardMeta, todayBadge } from '../../lib/actors/format'
import type { ActorItem, ActorRoster } from '../../lib/actors/roster'
import { Monogram } from '../ui/Monogram'
import { SectionHead } from '../ui/SectionHead'
import s from './actors.module.css'

export function TodayRail({
  items,
  roster,
  today,
  onOpen
}: {
  items: ActorItem[]
  roster: ActorRoster
  today: Date
  onOpen: (id: number) => void
}) {
  if (items.length === 0) return null
  return (
    <section className={s.section} data-testid="actors-today" aria-label="今日寿星">
      <SectionHead title="今日寿星" sub={`${today.getMonth() + 1} 月 ${today.getDate()} 日 · ${items.length} 位`} />
      <div className={s.rail}>
        {items.map(item => {
          const meta = cardMeta(item.dept, item.bdY, item.ddY)
          const badge = todayBadge(
            { y: item.bdY, m: item.bdM, d: item.bdD },
            { y: item.ddY, m: item.ddM, d: item.ddD },
            today
          )
          return (
            <button
              key={item.id}
              type="button"
              className={s.railItem}
              onClick={() => onOpen(item.id)}
              aria-label={`${item.name}，${meta}，${badge}`}
            >
              <span className={`${s.tile} ${s.railTile}`}>
                <Monogram name={item.name} seed={item.id} size="rail" />
                <span className={s.railTag}>{badge}</span>
              </span>
              <span className={s.name}>{item.name}</span>
              <span className={s.meta}>{meta}</span>
            </button>
          )
        })}
      </div>
      <span className="sr-only">共 {roster.n.toLocaleString()} 位影人，今日寿星按热度分档优先展示</span>
    </section>
  )
}
