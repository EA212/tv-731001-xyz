'use client'

/**
 * 影人卡片（机佬演员 · Layer 3 场景薄壳）：完全复用片库/首页同一只 FilmCard 骨架（variant="actors"）——
 * 2:3 海报框（PosterFrame 内放 TMDB 头像 ProgressiveImage，未取到 / 无头像 / 失败退回字像 Monogram）、
 * 上方 meta 行（职业 · 生卒，超长无缝滚动）+ 标题（静态姓名，单行超长无缝滚动）、左上角放大镜 ZoomButton、
 * hover 整卡上浮 4px、横屏左图右文（1:2 网格 + 滚动层 + 胶囊 + 简介 + 信息行 + 数据来源）、loading 骨架。
 * 不再自己写 DOM / 样式，凡是片库卡片有的结构与动效这里自动一致。
 *
 * 信息映射（影片卡 → 演员卡）：
 *   片名               → 姓名（静态名册姓名，保证「按姓名」排序与卡片标题同一口径）
 *   meta：年·地区·源数  → 职业 · 生卒（cardMeta，TMDB 返回后优先用 TMDB 职业 / 生日 / 忌日）
 *   海报               → TMDB 头像（w92 占位 → w185）
 *   评分 / 源数 / 备注  → 无（不硬造角标）
 *   放大镜             → 同款 ZoomButton，点开统一放大层：w342 大图 + 下拉出 ActorProfileDetail 档案
 *   横屏 detail        → 胶囊：出生年 / 职业；简介：TMDB 传记；信息行：译名 / 性别 / 生卒 / 出生地 / 别名 / 个人主页；来源：TMDB
 */
import type { CardLayout } from '../../lib/card-layout'
import { cardMeta, deptLabel, genderLabel, lifeLine } from '../../lib/actors/format'
import { parseDateParts, personPhotoUrl, type ActorPerson } from '../../lib/actors/person'
import type { ActorItem } from '../../lib/actors/roster'
import { useActorPerson } from '../../lib/actors/use-actors'
import { useCardSettings } from '../../lib/prefs'
import { useInView } from '../../lib/use-in-view'
import { FilmCard, type FilmCardDetail } from '../film-card/FilmCard'
import { Monogram } from '../ui/Monogram'
import { ProgressiveImage } from '../media/ProgressiveImage'

/** 横屏详情列里的演员信息行：全部来自人物数据，缺省自动跳过（与影片卡的 导演 / 主演 / 语言 同一套行样式）。 */
function detailRowsOf(item: ActorItem, person: ActorPerson | null | undefined, birthYear: number, deathYear: number, gender: string): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  if (person?.name && person.name !== item.name) rows.push({ label: '译名', value: person.name })
  const genderText = gender && gender !== 'not_specified' ? genderLabel(gender) : ''
  if (genderText) rows.push({ label: '性别', value: genderText })

  // 与放大层同一口径：TMDB 已返回但没忌日 = 在世，不混入静态里可能过时的忌日
  const tmdbBd = parseDateParts(person?.birthday ?? '')
  const tmdbDd = parseDateParts(person?.deathday ?? '')
  const bd = tmdbBd.y > 0 ? tmdbBd : { y: item.bdY, m: item.bdM, d: item.bdD }
  const dd = person ? tmdbDd : { y: item.ddY, m: item.ddM, d: item.ddD }
  if (birthYear || deathYear) rows.push({ label: '生卒', value: lifeLine(bd, dd, new Date()) })

  if (person?.placeOfBirth) rows.push({ label: '出生地', value: person.placeOfBirth })
  const aliasCount = person?.aliases.length || item.akaCount
  if (aliasCount > 0) rows.push({ label: '别名', value: `${aliasCount} 个` })
  if (person?.homepage) rows.push({ label: '个人主页', value: person.homepage })
  return rows
}

export function ActorCard({
  item,
  layout,
  onOpen
}: {
  item: ActorItem
  layout: CardLayout
  onOpen: (id: number) => void
}) {
  // 进入视口（含一屏预取边距）才按 person_id 走 TMDB 统一通道取头像 / 档案
  const [ref, inView] = useInView<HTMLDivElement>()
  const { data: person } = useActorPerson(item.id, inView)
  // 与其它场景一样读「卡片元素」开关（机佬演员场景：放大镜可关；影片专属元素在演员场景不展示）
  const settings = useCardSettings('actors')

  const name = item.name
  const dept = person?.department || item.dept
  const birthYear = person?.birthYear || item.bdY
  const deathYear = person?.deathYear || item.ddY
  const meta = cardMeta(dept, birthYear, deathYear)

  const profile = person?.profile ?? ''
  const fallback = <Monogram name={name} seed={item.id} size={layout === 'list' ? 'rail' : 'grid'} />
  const poster = profile ? (
    <ProgressiveImage
      src={personPhotoUrl(profile, 'w185')}
      placeholder={personPhotoUrl(profile, 'w92')}
      mode="progressive"
      alt=""
      fallback={fallback}
    />
  ) : fallback

  // 放大镜与点卡片走同一个入口：打开统一放大层（大图 + 下拉演员档案），不再另弹底部浮层
  const zoomSrc = profile ? personPhotoUrl(profile, 'w342') : undefined
  const gender = person?.gender || item.gender
  const detail: FilmCardDetail = {
    overview: person?.biography || undefined,
    rows: detailRowsOf(item, person, birthYear, deathYear, gender),
    source: person ? 'TMDB' : undefined
  }

  return (
    <FilmCard
      variant="actors"
      layout={layout === 'list' ? 'landscape' : 'portrait'}
      rootRef={ref}
      poster={poster}
      title={name}
      metaOverride={meta}
      year={birthYear ? String(birthYear) : undefined}
      area={dept ? deptLabel(dept) : undefined}
      detail={detail}
      settings={settings}
      zoomSrc={zoomSrc}
      onSelect={() => onOpen(item.id)}
      onZoom={() => onOpen(item.id)}
    />
  )
}
