'use client'

import { useState } from 'react'
import type { ComponentType } from 'react'
import { GestureScreen } from './gesture/GestureScreen'
import { requestUnlock } from './unlock'

export interface UnlockScreenProps {
  /** 解锁动作完成（图案正确）时调用，由外壳统一换令牌、跳转。 */
  onUnlock: () => void
}

interface LockScreenProps {
  /** 解锁成功后的落点，调用方已做过站内校验。 */
  target: string
  /** 解锁形态，默认手势。换成 PIN、口令或 WebAuthn 时传入对应实现即可。 */
  screen?: ComponentType<UnlockScreenProps>
}

/** 锁屏外壳：标题、解锁屏幕、失败提示与跳转，不关心具体怎么解锁。 */
export function LockScreen({ target, screen: Screen = GestureScreen }: LockScreenProps) {
  const [entered, setEntered] = useState(false)
  const [failed, setFailed] = useState(false)

  const go = () => window.location.replace(target)

  const unlock = () => {
    setFailed(false)
    requestUnlock()
      .then(() => {
        setEntered(true)
        go()
      })
      .catch(() => setFailed(true))
  }

  return (
    <main className="min-h-screen bg-black flex flex-col items-center justify-center px-6">
      <h1 className="text-3xl font-semibold text-white tracking-wide mb-12">机佬TV</h1>
      {entered ? (
        <button
          type="button"
          onClick={go}
          className="px-8 py-3 rounded-full bg-white text-black text-sm font-medium"
        >
          进入
        </button>
      ) : (
        <>
          <Screen onUnlock={unlock} />
          {failed && (
            <p role="alert" className="mt-2 text-sm text-red-400">
              解锁失败，请再试一次
            </p>
          )}
        </>
      )}
    </main>
  )
}
