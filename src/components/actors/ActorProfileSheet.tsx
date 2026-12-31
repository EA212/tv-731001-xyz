'use client'

/**
 * 人物档案浮层（机佬演员 · Layer 3）：复用 Layer 2 Sheet（底部升起 / 桌面居中、Esc / 遮罩关闭、关闭按钮吸顶）；
 * 头像复用 Layer 2 PosterFrame + ProgressiveImage（与名册卡片同一只框，档位更大）。
 * 静态数据包（core / detail / bio）只作备份：先按 person_id 走 TMDB 统一通道取档案（照片、译名、生卒、出生地、
 * 主页、简介、别名），成功即用返回数据替换；TMDB 没有简介或请求失败时，才回退加载静态 detail + bio（约 5.5MB）。
 */
import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Monogram } from '../ui/Monogram'
import { Pill } from '../ui/Pill'
import { PosterFrame } from '../ui/PosterFrame'
import { ProgressiveImage } from '../media/ProgressiveImage'
import { Sheet } from '../ui/Sheet'
import ui from '../ui/ui.module.css'
import { sliceBio } from '../../lib/actors/decode'
import { countryLabel, deptLabel, genderLabel, lifeLine } from '../../lib/actors/format'
import { parseDateParts, personPhotoUrl } from '../../lib/actors/person'
import { actorAt, aliasesOf, type ActorRoster } from '../../lib/actors/roster'
import { useActorDetail, useActorPerson, useAliasIndex } from '../../lib/actors/use-actors'
import s from './actors.module.css'

const CLAMP_THRESHOLD = 200

export function ActorProfileSheet({
  roster,
  row,
  onClose
}: {
  roster: ActorRoster
  row: number
  onClose: () => void
}) {
  const item = actorAt(roster, row)
  const personState = useActorPerson(item.id, true)
  const person = personState.data
  // TMDB 档案已在手且带简介 → 不必再拉 5.5MB 静态 detail + bio；没简介 / 没取到才回退静态备份
  const wantStatic = !personState.loading && !person?.biography
  const detailState = useActorDetail(roster, wantStatic)
  const alias = useAliasIndex(roster, false)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    setExpanded(false)
  }, [row])

  // ---- 展示字段：TMDB 返回优先，静态备份兜底 ----
  // 卡片标题用静态姓名；浮层换成 TMDB 本地化姓名，并在下方附上静态原名（两者不同时）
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
  const canClamp = bio.length > CLAMP_THRESHOLD

  const tmdbAliases = person?.aliases ?? []
  const staticAliases = alias.index ? aliasesOf(alias.index, row) : []
  const showAliases = tmdbAliases.length > 0 || item.akaCount > 0
  const aliasCount = tmdbAliases.length > 0 ? tmdbAliases.length : item.akaCount

  const profile = person?.profile ?? ''
  const portrait = profile ? (
    <ProgressiveImage
      src={personPhotoUrl(profile, 'w342')}
      placeholder={personPhotoUrl(profile, 'w185')}
      mode="progressive"
      alt=""
      fallback={<Monogram name={displayName} seed={item.id} size="lg" />}
    />
  ) : (
    <Monogram name={displayName} seed={item.id} size="lg" />
  )

  return (
    <Sheet open label={displayName} onClose={onClose}>
      <div className={s.profileTop}>
        <PosterFrame className={s.profilePhoto}>{portrait}</PosterFrame>
        <div className={s.profileInfo}>
          <h3 className={s.profileName}>{displayName}</h3>
          {originalName ? <p className={s.originalName}>{originalName}</p> : null}
          <div className={s.pills}>
            <Pill>{deptLabel(dept)}</Pill>
            {genderShow ? <Pill>{genderShow}</Pill> : null}
            {item.tier >= 5 && tierLabel ? (
              <Pill tone={item.tier >= 7 ? 'accent' : item.tier === 6 ? 'warn' : 'plain'}>
                热度 · {tierLabel}
              </Pill>
            ) : null}
          </div>
          <p className={s.life}>{life}</p>
          {region ? <p className={s.region}>{region}</p> : null}
          {homepage ? (
            <a className={s.homeLink} href={homepage} target="_blank" rel="noopener noreferrer">
              个人主页
              <ArrowUpRight aria-hidden />
            </a>
          ) : null}
        </div>
      </div>

      <section className={s.sheetSec}>
        <h4 className={s.secTitle}>简介</h4>
        {bio ? (
          <>
            <p className={s.bio} data-clamped={canClamp && !expanded ? 'true' : undefined}>
              {bio}
            </p>
            {canClamp ? (
              <button type="button" className={s.bioToggle} onClick={() => setExpanded(v => !v)}>
                {expanded ? '收起' : '展开全文'}
              </button>
            ) : null}
          </>
        ) : bioLoading ? (
          <div className={s.skelLines} aria-hidden>
            <span className={`${ui.skel} ${s.skelLine}`} />
            <span className={`${ui.skel} ${s.skelLine}`} style={{ width: '92%' }} />
            <span className={`${ui.skel} ${s.skelLine}`} style={{ width: '64%' }} />
          </div>
        ) : detailState.error && !detail ? (
          <>
            <p className={s.muted}>档案详情没加载下来，可能是网络不稳定。</p>
            <button type="button" className={s.aliasBtn} onClick={detailState.retry}>
              再试一次
            </button>
          </>
        ) : (
          <p className={s.muted}>暂未收录这位影人的简介。</p>
        )}
      </section>

      {showAliases ? (
        <section className={s.sheetSec}>
          <h4 className={s.secTitle}>
            别名 <span>{aliasCount}</span>
          </h4>
          {tmdbAliases.length > 0 ? (
            <div className={s.aliasList}>
              {tmdbAliases.map((name, i) => (
                <Pill key={`${name}-${i}`}>{name}</Pill>
              ))}
            </div>
          ) : staticAliases.length > 0 ? (
            <div className={s.aliasList}>
              {staticAliases.map((name, i) => (
                <Pill key={`${name}-${i}`}>{name}</Pill>
              ))}
            </div>
          ) : alias.loading ? (
            <p className={s.muted}>正在载入别名…</p>
          ) : alias.error ? (
            <button type="button" className={s.aliasBtn} onClick={alias.ensure}>
              别名没载入，点此重试
            </button>
          ) : (
            <button type="button" className={s.aliasBtn} onClick={alias.ensure}>
              查看 {item.akaCount} 个别名
            </button>
          )}
        </section>
      ) : null}

      <p className={s.footNote}>照片与资料优先取自 TMDb 影人档（按 person_id 现取）；请求失败时回退静态备份。</p>
    </Sheet>
  )
}
