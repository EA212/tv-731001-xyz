'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatLatency, runBench, type BenchResult } from '../../lib/bench'
import { MODELS } from '../../lib/models'
import { setModel, setTheme, usePreferences } from '../../lib/prefs'
import { resetAndReload } from '../../lib/reset'

const CONFIRM_WINDOW_MS = 4_000
/** 客户端兜底：服务端串行测完最多 45 秒，再给网络留余量。 */
const BENCH_TIMEOUT_MS = 55_000

type BenchStatus = 'idle' | 'running' | 'done' | 'error'

interface BenchState {
  status: BenchStatus
  results: Record<string, BenchResult>
  error: string
}

const EMPTY_BENCH: BenchState = { status: 'idle', results: {}, error: '' }

/**
 * 设置浮层：只放「全局」项。
 * 单个 store 的清理（观看历史、搜索记录）留在个人浮层，两边不互相调用。
 */
export function SettingsPanel() {
  const preferences = usePreferences()
  const [confirming, setConfirming] = useState(false)
  const confirmTimer = useRef<number | null>(null)

  const [bench, setBench] = useState<BenchState>(EMPTY_BENCH)
  const benchAbort = useRef<AbortController | null>(null)
  const benchTimer = useRef<number | null>(null)

  const stopBench = useCallback(() => {
    benchAbort.current?.abort()
    benchAbort.current = null
    if (benchTimer.current) {
      window.clearTimeout(benchTimer.current)
      benchTimer.current = null
    }
  }, [])

  useEffect(() => () => {
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
    stopBench()
  }, [stopBench])

  const resetEverything = () => {
    if (!confirming) {
      setConfirming(true)
      confirmTimer.current = window.setTimeout(() => setConfirming(false), CONFIRM_WINDOW_MS)
      return
    }
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
    setConfirming(false)
    // 不再逐个调 clearHistory / clearSearchHistory：那清的是「内容」，
    // 这里要清的是「这个人」，连偏好与 Cookie 一起换掉，刷新后由服务端重发 UID。
    resetAndReload()
  }

  const startBench = async () => {
    if (bench.status === 'running') return
    stopBench()

    const controller = new AbortController()
    benchAbort.current = controller
    benchTimer.current = window.setTimeout(() => controller.abort(), BENCH_TIMEOUT_MS)
    setBench({ status: 'running', results: {}, error: '' })

    try {
      const report = await runBench(
        MODELS.map(model => model.id),
        controller.signal
      )
      if (controller.signal.aborted) return
      const results = Object.fromEntries(report.results.map(item => [item.id, item]))
      setBench({ status: 'done', results, error: '' })
    } catch (error) {
      if (controller.signal.aborted) return
      const message = error instanceof Error ? error.message : '测速失败'
      setBench({ status: 'error', results: {}, error: message })
    } finally {
      if (benchTimer.current) {
        window.clearTimeout(benchTimer.current)
        benchTimer.current = null
      }
    }
  }

  /** 整段回完用时最短的那个算「最快」；全部失败时不标。 */
  const fastest = useMemo(() => {
    let best: { id: string; latency: number } | null = null
    for (const item of Object.values(bench.results)) {
      if (!item.ok || item.latency == null) continue
      if (!best || item.latency < best.latency) best = { id: item.id, latency: item.latency }
    }
    return best?.id ?? ''
  }, [bench.results])

  const failedCount = Object.values(bench.results).filter(item => !item.ok).length

  const benchLabel =
    bench.status === 'running' ? '测速中…' : bench.status === 'error' ? '测速失败' : '测速'

  const announcement =
    bench.status === 'done'
      ? fastest
        ? `测速完成，${MODELS.find(m => m.id === fastest)?.label ?? fastest} 最快，用时 ${formatLatency(bench.results[fastest]?.latency)}${failedCount ? `，${failedCount} 个未响应` : ''}`
        : '测速完成，所有模型都没有响应'
      : bench.status === 'error'
        ? `测速失败：${bench.error}`
        : ''

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title-lg">设置</div>
      </div>

      <div className="panel-section">
        <div className="panel-label" id="settings-theme-label">外观</div>
        <div className="segmented" role="group" aria-labelledby="settings-theme-label">
          <button
            type="button"
            data-autofocus={preferences.theme === 'dark' ? '' : undefined}
            aria-pressed={preferences.theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            深色
          </button>
          <button
            type="button"
            data-autofocus={preferences.theme === 'light' ? '' : undefined}
            aria-pressed={preferences.theme === 'light'}
            onClick={() => setTheme('light')}
          >
            浅色
          </button>
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-head">
          <div className="panel-label" id="settings-model-label">策展模型</div>
          <button
            type="button"
            className="bench-button"
            data-state={bench.status}
            aria-busy={bench.status === 'running'}
            aria-disabled={bench.status === 'running'}
            title={bench.status === 'error' ? bench.error : '逐个模型发一句话，看多久回完'}
            onClick={startBench}
          >
            {benchLabel}
          </button>
        </div>
        <div className="model-grid" role="group" aria-labelledby="settings-model-label">
          {MODELS.map(model => {
            const result = bench.results[model.id]
            return (
              <button
                key={model.id}
                type="button"
                className="model-option"
                aria-pressed={preferences.model === model.id}
                title={
                  result
                    ? result.ok
                      ? `${model.note} · 用时 ${formatLatency(result.latency)}`
                      : `${model.note} · ${result.error || '未响应'}`
                    : model.note
                }
                onClick={() => setModel(model.id)}
              >
                {model.label}
                {result ? (
                  <span
                    className="model-latency"
                    data-state={result.ok ? 'ok' : 'fail'}
                    data-fast={result.ok && fastest === model.id ? '' : undefined}
                  >
                    {result.ok ? formatLatency(result.latency) : '失败'}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>

      <div className="panel-section">
        <div className="panel-label">重置</div>
        <button
          type="button"
          className="panel-danger"
          data-confirm={confirming}
          onClick={resetEverything}
        >
          {confirming ? '再次点击确认清空' : '清空全部数据并重置 UID'}
        </button>
      </div>
    </div>
  )
}
