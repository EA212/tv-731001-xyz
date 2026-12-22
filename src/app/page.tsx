'use client'

import { useEffect, useState } from 'react'
import { LockScreen } from '../features/gate/LockScreen'
import { sanitizeNext, shareNameFromTarget } from '../lib/deeplink'
import { filmTitle } from '../lib/document-title'
import { useDocumentTitle } from '../lib/use-document-title'

/** 入口页：锁屏关闭时 middleware 会直接跳过这里，因此本页不需要再判断开关。 */
export default function Home() {
  const [target, setTarget] = useState('/jilaotv')

  useEffect(() => {
    // 分享链接带回跳目标时原样跳回。
    setTarget(sanitizeNext(new URLSearchParams(window.location.search).get('next')) ?? '/jilaotv')
  }, [])

  // 锁屏页也带片名：分享链接被门禁拦下时，标签页已是影片标题；没有片名则回落站点标题。
  useDocumentTitle(filmTitle(shareNameFromTarget(target)))

  return <LockScreen target={target} />
}
