'use client'

/** 区段标题（Layer 2 骨架件）：红色竖条 + 粗标题 + 右侧补充说明 / 操作，全站栏目头同一语汇。 */
import type { ReactNode } from 'react'
import ui from './ui.module.css'

export function SectionHead({
  title,
  sub,
  action
}: {
  title: string
  sub?: string
  /** 标题行右侧操作（如布局切换 / 计数），贴右对齐 */
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className={ui.blockHead}>
      <h3 className={ui.blockTitle}>{title}</h3>
      {sub ? <span className={ui.blockSub}>{sub}</span> : null}
      {action ? <span className={ui.blockAction}>{action}</span> : null}
    </div>
  )
}
