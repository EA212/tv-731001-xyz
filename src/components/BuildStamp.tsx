'use client'

/**
 * 构建标识：页尾最底部（「片源与海报来自公开影视资料库」下一行）的版本戳。
 * 版本串（日期.哈希）用于判定是不是新构建；构建时间按访问者本地时区显示到秒（24 小时制）。
 * 删除本文件 + 页面里的一行引用即可完全移除；设 NEXT_PUBLIC_BUILD_STAMP=off 关闭。
 */

import { useEffect, useState } from 'react'

const VERSION = process.env.NEXT_PUBLIC_BUILD_VERSION
const BUILT_AT = process.env.NEXT_PUBLIC_BUILD_TIME

/** 构建机时区不可控，所以存 UTC，展示时转成访问者本地时间。 */
function formatBuildTime(iso: string): string | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function BuildStamp() {
  // 首屏先渲染版本串，挂载后再补时间：服务端与客户端首帧一致，不会水合报错。
  const [builtAt, setBuiltAt] = useState<string | null>(null)

  useEffect(() => {
    if (BUILT_AT) setBuiltAt(formatBuildTime(BUILT_AT))
  }, [])

  if (process.env.NEXT_PUBLIC_BUILD_STAMP === 'off' || !VERSION) return null

  const hash = VERSION.split('.').pop()
  return <span className="build-stamp">{builtAt ? `${builtAt} · ${hash}` : VERSION}</span>
}
