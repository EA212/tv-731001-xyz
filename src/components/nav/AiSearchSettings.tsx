'use client'

/**
 * 设置面板「AI 搜索」分组内容：模型切换 + 测速。
 *
 * 只展示前端白名单里的两个免费模型（GLM-4-Flash / DeepSeek Flash），
 * 真正的厂商与密钥在服务端；测速状态在 bench 模块里，关掉设置面板不中断。
 */
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react'
import {
  cooldownLeft,
  formatCooldown,
  formatLatency,
  getBenchState,
  hydrateBench,
  runBench,
  subscribeBench
} from '../../lib/bench'
import { MODELS } from '../../lib/models'
import { setAiModel, usePreferences } from '../../lib/prefs'

export function AiSearchSettings() {
  const preferences = usePreferences()
  const labelId = useId()
  const bench = useSyncExternalStore(subscribeBench, getBenchState, getBenchState)

  useEffect(() => {
    hydrateBench()
  }, [])

  // 冷却倒计时：每秒走一格，到点按钮自动恢复。
  const cooldown = cooldownLeft(bench)
  const cooling = bench.status !== 'running' && cooldown > 0
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!cooling) return
    const timer = window.setInterval(() => setTick(value => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [cooling])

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
    bench.status === 'running'
      ? `测速中 ${bench.done}/${bench.total}`
      : cooling
        ? formatCooldown(cooldown)
        : '测速'

  const announcement =
    bench.status === 'done'
      ? fastest
        ? `测速完成，${MODELS.find(m => m.id === fastest)?.label ?? fastest} 最快，用时 ${formatLatency(bench.results[fastest]?.latency)}${failedCount ? `，${failedCount} 个未响应` : ''}`
        : '测速完成，所有模型都没有响应'
      : ''

  const startBench = () => {
    void runBench(MODELS.map(model => model.id))
  }

  return (
    <>
      <div className="panel-section-head">
        <div className="panel-label" id={labelId}>AI 模型</div>
        <button
          type="button"
          className="bench-button"
          data-state={bench.status}
          disabled={bench.status === 'running' || cooling}
          title={
            bench.status === 'running'
              ? '正在逐个测，关掉面板也会继续'
              : cooling
                ? `测速冷却中，${formatCooldown(cooldown)} 后可再测`
                : '逐个模型发一句话，看多久回完'
          }
          onClick={startBench}
        >
          {benchLabel}
        </button>
      </div>
      <div className="model-grid" role="group" aria-labelledby={labelId}>
        {MODELS.map(model => {
          const result = bench.results[model.id]
          return (
            <button
              key={model.id}
              type="button"
              className="model-option"
              aria-pressed={preferences.aiModel === model.id}
              title={
                result
                  ? result.ok
                    ? `${model.note} · 用时 ${formatLatency(result.latency)}`
                    : `${model.note} · ${result.error || '未响应'}`
                  : model.note
              }
              onClick={() => setAiModel(model.id)}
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
      <p className="panel-hint">只在普通检索没有结果时由 AI 兜底纠错，正常搜索不受影响。</p>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </>
  )
}
