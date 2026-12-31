'use client'

/**
 * 人物档案浮层（机佬演员 · Layer 3）：复用 Layer 2 Sheet（底部升起 / 桌面居中、Esc / 遮罩关闭、关闭按钮吸顶）。
 * 数据分两层到达：core 立刻给出姓名 / 职业 / 生卒 / 热度；detail.br 到达后补出生地全称与主页；
 * bio.br（5.17MB）到达后补简介（未到时给骨架，不阻塞头部）。别名按需载入，不跟着档案白拉 1MB。
 */
import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Monogram } from '../ui/Monogram'
import { Pill } from '../ui/Pill'
import { Sheet } from '../ui/Sheet'
import ui from '../ui/ui.module.css'
import { sliceBio } from '../../lib/actors/decode'
import { countryLabel, deptLabel, genderLabel, lifeLine } from '../../lib/actors/format'
import { actorAt, aliasesOf, type ActorRoster } from '../../lib/actors/roster'
import { useActorDetail, useAliasIndex } from '../../lib/actors/use-actors'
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
  const detailState = useActorDetail(roster, true)
  const alias = useAliasIndex(roster, false)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    setExpanded(false)
  }, [row])

  const detail = detailState.detail
  const pob = detail && item.pobIdx > 0 ? detail.pobLines[item.pobIdx - 1] ?? '' : ''
  const country = item.countryIdx > 0 ? countryLabel(roster.meta.countries[item.countryIdx]) : ''
  const region = [country, pob].filter(Boolean).join(' · ')
  const hpIdx = detail ? detail.hpByRow[row] : -1
  const homepage = hpIdx >= 0 && detail ? detail.hpLines[hpIdx] ?? '' : ''
  const bio = detail && detailState.bio ? sliceBio(detail, detailState.bio, row) : ''
  const bioLoading = detailState.loadingDetail || detailState.loadingBio
  const aliases = alias.index ? aliasesOf(alias.index, row) : []
  const tierLabel = roster.meta.popTiers.labels[item.tier] ?? ''
  const canClamp = bio.length > CLAMP_THRESHOLD

  return (
    <Sheet open label={item.name} onClose={onClose}>
      <div className={s.profileTop}>
        <Monogram name={item.name} seed={item.id} size="lg" />
        <div className={s.profileInfo}>
          <h3 className={s.profileName}>{item.name}</h3>
          <div className={s.pills}>
            <Pill>{deptLabel(item.dept)}</Pill>
            {item.gender !== 'not_specified' ? <Pill>{genderLabel(item.gender)}</Pill> : null}
            {item.tier >= 5 && tierLabel ? (
              <Pill tone={item.tier >= 7 ? 'accent' : item.tier === 6 ? 'warn' : 'plain'}>
                热度 · {tierLabel}
              </Pill>
            ) : null}
          </div>
          <p className={s.life}>
            {lifeLine(
              { y: item.bdY, m: item.bdM, d: item.bdD },
              { y: item.ddY, m: item.ddM, d: item.ddD },
              new Date()
            )}
          </p>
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
        {detailState.error && !detail ? (
          <>
            <p className={s.muted}>档案详情没加载下来，可能是网络不稳定。</p>
            <button type="button" className={s.aliasBtn} onClick={detailState.retry}>
              再试一次
            </button>
          </>
        ) : bio ? (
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
        ) : (
          <p className={s.muted}>暂未收录这位影人的简介。</p>
        )}
      </section>

      {item.akaCount > 0 ? (
        <section className={s.sheetSec}>
          <h4 className={s.secTitle}>
            别名 <span>{item.akaCount}</span>
          </h4>
          {aliases.length > 0 ? (
            <div className={s.aliasList}>
              {aliases.map((name, i) => (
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

      <p className={s.footNote}>资料来自 TMDb 影人档；简介按 800 字截断。</p>
    </Sheet>
  )
}
