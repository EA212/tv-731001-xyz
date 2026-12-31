'use client'

/**
 * 影人卡片（机佬演员 · Layer 3 场景件）：
 * 照片框复用 Layer 2 的 PosterFrame（与片库影片卡同一只 2:3 海报框），框里放按 person_id 取到的 TMDB 头像
 * （progressive：先 w92 后 w185）；未取到 / 无头像 / 加载失败时退回静态字像 Monogram。
 * 竖版 = 海报框 + 姓名两行 + 副信息；横屏 = 左海报框右信息（与片库横屏卡同一左图右文结构）。
 * 静态数据包只作首屏：姓名 / 职业 / 生卒立刻可见；TMDB 返回后替换副信息与照片，卡片标题保留静态姓名
 * （「按姓名」排序用的就是这份姓名，避免中文译名与 A–Z 顺序错位；TMDB 译名在人物档案浮层里展示）。
 */
import type { CardLayout } from '../../lib/card-layout'
import { cardMeta } from '../../lib/actors/format'
import { personPhotoUrl } from '../../lib/actors/person'
import type { ActorItem } from '../../lib/actors/roster'
import { useActorPerson } from '../../lib/actors/use-actors'
import { useInView } from '../../lib/use-in-view'
import { Monogram } from '../ui/Monogram'
import { PosterFrame } from '../ui/PosterFrame'
import { ProgressiveImage } from '../media/ProgressiveImage'
import s from './actors.module.css'

export function ActorCard({
  item,
  layout,
  onOpen
}: {
  item: ActorItem
  layout: CardLayout
  onOpen: (id: number) => void
}) {
  // 进入视口（含一屏预取边距）才按 person_id 去 TMDB 取头像 / 档案
  const [ref, inView] = useInView<HTMLButtonElement>()
  const { data: person } = useActorPerson(item.id, inView)

  const name = item.name
  const dept = person?.department || item.dept
  const birthYear = person?.birthYear || item.bdY
  const deathYear = person?.deathYear || item.ddY
  const meta = cardMeta(dept, birthYear, deathYear)
  const aria = `${name}，${meta}`

  const profile = person?.profile ?? ''
  const fallback = <Monogram name={name} seed={item.id} size={layout === 'list' ? 'rail' : 'grid'} />
  const portrait = profile ? (
    <ProgressiveImage
      src={personPhotoUrl(profile, 'w185')}
      placeholder={personPhotoUrl(profile, 'w92')}
      mode="progressive"
      alt=""
      fallback={fallback}
    />
  ) : fallback

  if (layout === 'list') {
    const bio = person?.biography ?? ''
    return (
      <button type="button" ref={ref} className={s.listCard} onClick={() => onOpen(item.id)} aria-label={aria}>
        <PosterFrame>{portrait}</PosterFrame>
        <span className={s.listBody}>
          <span className={s.listName}>{name}</span>
          <span className={s.listMeta}>{meta}</span>
          {bio ? <span className={s.listBio}>{bio}</span> : null}
        </span>
      </button>
    )
  }

  return (
    <button type="button" ref={ref} className={s.card} onClick={() => onOpen(item.id)} aria-label={aria}>
      <PosterFrame className={s.poster}>{portrait}</PosterFrame>
      <span className={s.name}>{name}</span>
      <span className={s.meta}>{meta}</span>
    </button>
  )
}
