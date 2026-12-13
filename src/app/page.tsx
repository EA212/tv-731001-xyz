'use client'

import { useEffect, useState } from 'react'
import { LockScreen } from '../features/gate/LockScreen'
import { sanitizeNext } from '../lib/deeplink'

/** 入口页：锁屏关闭时 middleware 会直接跳过这里，因此本页不需要再判断开关。 */
export default function Home() {
  const [target, setTarget] = useState('/jilaotv')

  useEffect(() => {
    // 分享链接带回跳目标时原样跳回。
    setTarget(sanitizeNext(new URLSearchParams(window.location.search).get('next')) ?? '/jilaotv')
  }, [])

  return <LockScreen target={target} />
}
