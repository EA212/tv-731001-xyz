'use client'

/**
 * 人物档案（机佬演员 · Layer 3）：不再单独弹底部浮层，改成片库同款「放大镜」——
 * 复用 Layer 2 的 ZoomLightbox（大图 + 向下箭头 + 下拉看详情）+ ProfileSheet（透明白字详情，与影片放大层同一份）。
 * 大图 = TMDB 头像 w342（没有照片时放字像 Monogram hero），下拉后是演员档案：
 * 译名 / 原名 / 职业 / 性别 / 热度 / 生卒 / 出生地 / 个人主页 / 简介（可折叠）/ 别名 / 数据来源脚注，
 * 标题行右侧是收藏按钮（与影片放大层同一只 FavoriteButton，走 watch-history 同一套收藏与同步）。
 * 静态数据包（core / detail / bio）只作备份：先按 person_id 走 TMDB 统一通道取档案，失败或没简介时才回退静态备份。
 */
import { FavoriteButton } from '../FavoriteButton'
import { Monogram } from '../ui/Monogram'
import {
  ProfileSheet,
  ProfileSheetChipButton,
  type ProfileSheetMeta,
  type ProfileSheetRow
} from '../ui/ProfileSheet'
import { ZoomLightbox, type ZoomTarget } from '../media/ZoomLightbox'
import { sliceBio } from '../../lib/actors/decode'
import { actorFavoriteContext } from '../../lib/actors/favorite'
import { countryLabel, deptLabel, genderLabel, lifeLine } from '../../lib/actors/format'
import { parseDateParts, personPhotoUrl } from '../../lib/actors/person'
import { actorAt, aliasesOf, type ActorRoster } from '../../lib/actors/roster'
import { useActorDetail, useActorPerson, useAliasIndex } from '../../lib/actors/use-actors'

const CLAMP_THRESHOLD = 200

/** 放大镜（打开中的那一位演员）：照片走 TMDB 统一通道 w342，下拉详情是 ActorProfileDetail。 */
export function ActorZoom({ roster, row, onClose }: { roster: ActorRoster; row: number; onClose: () => void }) {
  const item = actorAt(roster, row)
  const { data: person } = useActorPerson(item.id, true)
  const displayName = person?.name || item.name
  const profile = person?.profile ?? ''

  const target: ZoomTarget = {
    src: profile ? personPhotoUrl(profile, 'w342') : '',
    alt: displayName,
    fallback: <Monogram name={displayName} seed={item.id} size="hero" />
  }

  return (
    <ZoomLightbox target={target} detail={<ActorProfileDetail roster={roster} row={row} />} onClose={onClose} />
  )
}

/** 放大层下拉后的演员档案：结构与影片放大层同为 ProfileSheet，字段与旧人物档案浮层一一对应。 */
export function ActorProfileDetail({ roster, row }: { roster: ActorRoster; row: number }) {
  const item = actorAt(roster, row)
  const personState = useActorPerson(item.id, true)
  const person = personState.data
  // TMDB 档案已在手且带简介 → 不必再拉 5.5MB 静态 detail + bio；没简介 / 没取到才回退静态备份
  const wantStatic = !personState.loading && !person?.biography
  const detailState = useActorDetail(roster, wantStatic)
  const alias = useAliasIndex(roster, false)

  // ---- 展示字段：TMDB 返回优先，静态备份兜底 ----
  // 放大层标题用 TMDB 本地化姓名；与卡片标题（静态姓名）不同时，把静态姓名作为原名附在下面
  const displayName = person?.name || item.name
  const originalName = person?.name && person.name !== item.name ? item.name : ''
  const dept = person?.department || item.dept
  const gender = person?.gender || item.gender
  const genderShow = gender && gender !== 'not_specified' ? genderLabel(gender) : ''
  const tierLabel = roster.meta.popTiers.labels[item.tier] ?? ''

  const tmdbBd = parseDateParts(person?.birthday ?? '')
  const tmdbDd = parseDateParts(person?.deathday ?? '')
  const bd = tmdbBd.y > 0 ? tmdbBd : { y: item.bdY, m: item.bdM, d: item.bdD }
  // TMDB 已返回但没忌日 = 在世：不再混入静态里可能过时的忌日
  const dd = person ? tmdbDd : { y: item.ddY, m: item.ddM, d: item.ddD }
  const life = lifeLine(bd, dd, new Date())

  const detail = detailState.detail
  const staticPob = detail && item.pobIdx > 0 ? detail.pobLines[item.pobIdx - 1] ?? '' : ''
  const country = item.countryIdx > 0 ? countryLabel(roster.meta.countries[item.countryIdx]) : ''
  const region = person?.placeOfBirth || [country, staticPob].filter(Boolean).join(' · ')

  const hpIdx = detail ? detail.hpByRow[row] : -1
  const staticHomepage = hpIdx >= 0 && detail ? detail.hpLines[hpIdx] ?? '' : ''
  const homepage = person?.homepage || staticHomepage

  const staticBio = detail && detailState.bio ? sliceBio(detail, detailState.bio, row) : ''
  const bio = person?.biography || staticBio
  const staticPending =
    wantStatic &&
    !staticBio &&
    !detailState.error &&
    (detailState.loadingDetail || detailState.loadingBio || !detail)
  const bioLoading = personState.loading || staticPending

  const tmdbAliases = person?.aliases ?? []
  const staticAliases = alias.index ? aliasesOf(alias.index, row) : []
  const showAliases = tmdbAliases.length > 0 || item.akaCount > 0
  const aliasCount = tmdbAliases.length > 0 ? tmdbAliases.length : item.akaCount

  // ---- 映射到 ProfileSheet 槽位（与影片放大层同一套排版，字段全部来自演员数据） ----
  // 姓名下方小字：演员 · 地区 · 出生年（与卡片 meta 同一顺序，未知项自动跳过）
  const birthYear = person?.birthYear || item.bdY
  const meta: ProfileSheetMeta[] = [{ text: deptLabel(dept) }]
  if (country) meta.push({ text: country })
  if (birthYear) meta.push({ text: String(birthYear) })

  // 信息行：性别 / 生卒 / 热度 / 出生地 / 别名 / 主页（热度角标在卡片右上角，放大层保留文案，信息不丢）
  const rows: ProfileSheetRow[] = []
  if (genderShow) rows.push({ label: '性别', value: genderShow })
  rows.push({ label: '生卒', value: life })
  if (tierLabel) rows.push({ label: '热度', value: tierLabel })
  if (region) rows.push({ label: '出生地', value: region })
  if (showAliases) rows.push({ label: '别名', value: `${aliasCount} 个` })
  if (homepage) rows.push({ label: '主页', value: homepage, href: homepage })

  const overviewEmpty =
    detailState.error && !detail ? (
      <>
        档案详情没加载下来，可能是网络不稳定。
        <button type="button" onClick={detailState.retry}>再试一次</button>
      </>
    ) : (
      <>暂未收录这位影人的简介。</>
    )

  let keywordsAction = null
  let keywordsNote: string | undefined
  if (showAliases && tmdbAliases.length === 0 && staticAliases.length === 0) {
    if (alias.loading) keywordsNote = '正在载入别名…'
    else if (alias.error) {
      keywordsAction = (
        <ProfileSheetChipButton onClick={alias.ensure}>别名没载入，点此重试</ProfileSheetChipButton>
      )
    } else {
      keywordsAction = (
        <ProfileSheetChipButton onClick={alias.ensure}>查看 {item.akaCount} 个别名</ProfileSheetChipButton>
      )
    }
  }

  return (
    <ProfileSheet
      title={displayName}
      originalTitle={originalName || undefined}
      action={<FavoriteButton context={actorFavoriteContext(item, person)} />}
      meta={meta}
      overview={bio || undefined}
      overviewClampAt={CLAMP_THRESHOLD}
      overviewLoading={bioLoading}
      overviewEmpty={overviewEmpty}
      rows={rows}
      keywords={tmdbAliases.length > 0 ? tmdbAliases : staticAliases}
      keywordsAction={keywordsAction}
      keywordsNote={keywordsNote}
      source="TMDB"
      sourceNote="（按 person_id 现取；请求失败时回退静态备份）"
    />
  )
}
