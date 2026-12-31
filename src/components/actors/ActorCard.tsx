'use client'

/**
 * 影人卡片（机佬演员 · Layer 3 场景件）：竖版 = 字像 2:3 + 姓名两行 + 职业 · 生卒；
 * 横屏 = 一行一张，左字像右信息。点整卡打开人物档案。
 */
import type { CardLayout } from '../../lib/card-layout'
import { cardMeta, heatBars, heatLabel } from '../../lib/actors/format'
import type { ActorItem, ActorRoster } from '../../lib/actors/roster'
import { Monogram } from '../ui/Monogram'
import s from './actors.module.css'

/** 热度条：5 格小柱 + 仅高档文字（榜单行与横屏卡共用）。 */
export function HeatMeter({ tier, labels, showLabel = true }: { tier: number; labels: string[]; showLabel?: boolean }) {
  const on = heatBars(tier)
  const label = showLabel ? heatLabel(labels, tier) : ''
  return (
    <>
      <span className={s.heat} aria-hidden>
        {[0, 1, 2, 3, 4].map(i => (
          <i key={i} data-on={i < on ? 'true' : undefined} />
        ))}
      </span>
      {label ? <span className={s.heatLabel}>{label}</span> : null}
    </>
  )
}

export function ActorCard({
  item,
  roster,
  layout,
  onOpen
}: {
  item: ActorItem
  roster: ActorRoster
  layout: CardLayout
  onOpen: (id: number) => void
}) {
  const meta = cardMeta(item.dept, item.bdY, item.ddY)
  const aria = `${item.name}，${meta}`

  if (layout === 'list') {
    return (
      <button type="button" className={s.listCard} onClick={() => onOpen(item.id)} aria-label={aria}>
        <Monogram name={item.name} seed={item.id} size="row" />
        <span className={s.listBody}>
          <span className={s.listName}>{item.name}</span>
          <span className={s.listMeta}>
            {meta}
            {item.akaCount > 0 ? ` · 别名 ${item.akaCount}` : ''}
          </span>
        </span>
        <span className={s.listEnd} aria-hidden>
          <HeatMeter tier={item.tier} labels={roster.meta.popTiers.labels} />
        </span>
      </button>
    )
  }

  return (
    <button type="button" className={s.card} onClick={() => onOpen(item.id)} aria-label={aria}>
      <span className={s.tile}>
        <Monogram name={item.name} seed={item.id} size="grid" />
      </span>
      <span className={s.name}>{item.name}</span>
      <span className={s.meta}>{meta}</span>
    </button>
  )
}
