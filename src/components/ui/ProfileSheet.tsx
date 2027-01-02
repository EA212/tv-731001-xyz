'use client'

/**
 * 放大层详情 sheet（Layer 2 骨架）：大图浮层下拉后展示的档案排版——透明底、白字层级、720px 居中、rise 入场，
 * 与影片放大层、演员放大层共用同一份结构与样式（只依赖 Layer 1 token）。
 * 结构固定为：头（标题 + 可选小海报 / 原名 / 收藏 action / meta 胶囊）→ 标签 → 简介（可折叠）→ 信息行 → 关键词行 → 数据来源。
 * 另导出同容器的骨架态 / 状态文案 / 关键词行按钮，场景层只需填数据，不再各自写一套详情样式。
 */
import { useEffect, useState, type ReactNode } from 'react'
import s from './ProfileSheet.module.css'

export interface ProfileSheetMeta {
  text: string
  /** score：评分胶囊（金黄色） */
  tone?: 'score'
}

export interface ProfileSheetTag {
  label: string
  /** accent：主题红；gold：地区金 */
  tone?: 'accent' | 'gold'
}

export interface ProfileSheetRow {
  label: string
  value?: string
  /** 配了 href 就把值渲染成新窗口链接 */
  href?: string
}

interface Props {
  title: string
  originalTitle?: string
  /** 可选的小海报（放大层大图已在上面，默认不传） */
  poster?: ReactNode
  /** 标题行右侧的操作（收藏按钮） */
  action?: ReactNode
  tagline?: string
  meta?: ProfileSheetMeta[]
  tags?: ProfileSheetTag[]
  overview?: string
  /** 简介超过该字符数时默认折叠为 6 行，并出「展开全文 / 收起」 */
  overviewClampAt?: number
  /** 简介加载中：渲染同宽骨架行 */
  overviewLoading?: boolean
  /** 无简介时的占位节点（提示文案 / 重试按钮） */
  overviewEmpty?: ReactNode
  rows?: ProfileSheetRow[]
  keywords?: string[]
  /** 关键词行末尾追加的自定义节点（如「查看 N 个别名」按钮） */
  keywordsAction?: ReactNode
  /** 关键词行提示文案（无关键词时显示，如「正在载入别名…」） */
  keywordsNote?: string
  source: string
  /** 紧跟数据来源的脚注（如「（按 person_id 现取；失败回退静态备份）」） */
  sourceNote?: string
}

export function ProfileSheet({
  title,
  originalTitle,
  poster,
  action,
  tagline,
  meta,
  tags,
  overview,
  overviewClampAt,
  overviewLoading = false,
  overviewEmpty,
  rows,
  keywords,
  keywordsAction,
  keywordsNote,
  source,
  sourceNote
}: Props) {
  const [expanded, setExpanded] = useState(false)

  // 换了一条档案（标题 / 简介变了）就收起展开态
  useEffect(() => {
    setExpanded(false)
  }, [title, overview])

  const clampable = overviewClampAt !== undefined && !!overview && overview.length > overviewClampAt
  const hasKeywordsRow =
    (keywords !== undefined && keywords.length > 0) || keywordsAction != null || !!keywordsNote
  const visibleRows = (rows ?? []).filter(row => row.value || row.href)

  return (
    <div className={s.sheet}>
      <div className={s.head}>
        {poster != null && <span className={s.poster}>{poster}</span>}
        <div className={s.headText}>
          <div className={s.titleRow}>
            <h2 className={s.title}>{title}</h2>
            {action != null && <span className={s.action}>{action}</span>}
          </div>
          {originalTitle && originalTitle !== title ? (
            <div className={s.original}>{originalTitle}</div>
          ) : null}
          {tagline ? <p className={s.tagline}>{tagline}</p> : null}
          {meta && meta.length > 0 ? (
            <div className={s.meta}>
              {meta.map((item, i) => (
                <span key={`${item.text}-${i}`} className={item.tone === 'score' ? s.score : undefined}>
                  {item.text}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {tags && tags.length > 0 ? (
        <div className={s.tags}>
          {tags.map((tag, i) => (
            <span
              key={`${tag.label}-${i}`}
              className={tag.tone === 'gold' ? `${s.tag} ${s.tagGold}` : s.tag}
            >
              {tag.label}
            </span>
          ))}
        </div>
      ) : null}

      {overview ? (
        <>
          <p className={s.overview} data-clamped={clampable && !expanded ? 'true' : undefined}>
            {overview}
          </p>
          {clampable ? (
            <button type="button" className={s.overviewToggle} onClick={() => setExpanded(prev => !prev)}>
              {expanded ? '收起' : '展开全文'}
            </button>
          ) : null}
        </>
      ) : overviewLoading ? (
        <div className={s.overviewLoading} aria-hidden>
          <span className={`${s.line}`} />
          <span className={s.line} style={{ width: '92%' }} />
          <span className={s.line} style={{ width: '64%' }} />
        </div>
      ) : overviewEmpty != null ? (
        <div className={s.overviewEmpty}>{overviewEmpty}</div>
      ) : null}

      {visibleRows.length > 0 ? (
        <div className={s.rows}>
          {visibleRows.map(row => (
            <div className={s.row} key={row.label}>
              <span className={s.rowLabel}>{row.label}</span>
              <span className={s.rowValue}>
                {row.href ? (
                  <a className={s.rowLink} href={row.href} target="_blank" rel="noopener noreferrer">
                    {row.value || row.href}
                  </a>
                ) : (
                  row.value
                )}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {hasKeywordsRow ? (
        <div className={s.keywords}>
          {keywords?.map((keyword, i) => (
            <span className={s.keyword} key={`${keyword}-${i}`}>{keyword}</span>
          ))}
          {keywordsAction}
          {(!keywords || keywords.length === 0) && keywordsNote ? (
            <span className={s.keywordsNote}>{keywordsNote}</span>
          ) : null}
        </div>
      ) : null}

      <div className={s.src}>
        数据来源 · {source}
        {sourceNote ?? ''}
      </div>
    </div>
  )
}

/** 关键词行里的文字按钮（与 .keyword 同高同圆角，用于「查看 N 个别名 / 重试」） */
export function ProfileSheetChipButton({
  onClick,
  children
}: {
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" className={s.chipBtn} onClick={onClick}>
      {children}
    </button>
  )
}

/** 放大层详情骨架（透明同容器，加载完成不跳动） */
export function ProfileSheetSkeleton() {
  return (
    <div className={s.skeleton} aria-busy="true">
      <span className="sr-only" role="status">正在加载档案…</span>
      <span className={`${s.line} ${s.skTitle}`} aria-hidden="true" />
      <span className={`${s.line} ${s.skShort}`} aria-hidden="true" />
      <span className={`${s.line} ${s.skTagRow}`} aria-hidden="true" />
      <span className={s.line} aria-hidden="true" />
      <span className={`${s.line} ${s.skShort}`} aria-hidden="true" />
    </div>
  )
}

/** 放大层详情状态文案（透明同容器，如「没找到档案 / 加载失败」） */
export function ProfileSheetState({ children }: { children: ReactNode }) {
  return <div className={s.state}>{children}</div>
}
