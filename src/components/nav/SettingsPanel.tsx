'use client'

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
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
import {
  setModel,
  setPosterImageSize,
  setPosterImageSource,
  setPosterLoadMode,
  setTheme,
  usePreferences,
  type ThemePreference
} from '../../lib/prefs'
import {
  IMAGE_LOAD_MODE_OPTIONS,
  IMAGE_SCENES,
  IMAGE_SIZE_OPTIONS,
  IMAGE_SOURCE_OPTIONS
} from '../../lib/image-loading/scenes'
import { resetAndReload } from '../../lib/reset'
import { useUid } from '../../lib/identity'
import { IdentityField } from './IdentityField'

const CONFIRM_WINDOW_MS = 4_000

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'dark', label: '深色' },
  { value: 'light', label: '浅色' }
]
/** 通用二选一分段控件：主题 / 图源 / 加载方式共用。 */
function SegmentedControl<T extends string>({
  labelledBy,
  value,
  options,
  onChange,
  columns = 2
}: {
  labelledBy: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  columns?: number
}) {
  return (
    <div
      className="segmented"
      data-cols={columns === 2 ? undefined : columns}
      role="group"
      aria-labelledby={labelledBy}
    >
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          data-autofocus={value === option.value ? '' : undefined}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** 独立成段的设置项（如外观）。 */
function SegmentedOption<T extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  const id = useId()
  return (
    <div className="panel-section">
      <div className="panel-label" id={id}>{label}</div>
      <SegmentedControl labelledBy={id} value={value} options={options} onChange={onChange} />
    </div>
  )
}

/** 分组内的子选项行：同一标题下多个维度（图源 / 加载方式）。 */
function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
  columns,
  hint
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  columns?: number
  hint?: string
}) {
  const id = useId()
  return (
    <div className="panel-field">
      <div className="panel-field-label" id={id}>{label}</div>
      <SegmentedControl
        labelledBy={id}
        value={value}
        options={options}
        onChange={onChange}
        columns={columns}
      />
      {hint && <p className="panel-hint">{hint}</p>}
    </div>
  )
}

/**
 * 设置浮层：只放「全局」项。
 * 单个 store 的清理（观看历史、搜索记录）留在个人浮层，两边不互相调用。
 */
export function SettingsPanel() {
  const preferences = usePreferences()
  const uid = useUid()
  const [confirming, setConfirming] = useState(false)
  const confirmTimer = useRef<number | null>(null)

  // 测速状态在模块里：关掉浮层不中断，重新打开接着显示进度和结果。
  const bench = useSyncExternalStore(subscribeBench, getBenchState, getBenchState)

  useEffect(() => {
    hydrateBench()
  }, [])

  useEffect(() => () => {
    if (confirmTimer.current) window.clearTimeout(confirmTimer.current)
  }, [])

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

  const startBench = () => {
    void runBench(MODELS.map(model => model.id))
  }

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

  return (
    <div className="panel">
      <div className="panel-head">
        <div className="panel-title-lg">设置</div>
      </div>

      <SegmentedOption
        label="外观"
        value={preferences.theme}
        options={THEME_OPTIONS}
        onChange={setTheme}
      />

      {IMAGE_SCENES.map(scene => {
        const sourceScene = scene.id === 'search' ? null : scene.id
        return (
          <div className="panel-section" key={scene.id}>
            <div className="panel-label">{scene.label}</div>
            <div className="panel-fields">
              {sourceScene && (
                <SegmentedField
                  label="图片源"
                  value={preferences.posterImageSources[sourceScene]}
                  options={IMAGE_SOURCE_OPTIONS}
                  onChange={source => setPosterImageSource(sourceScene, source)}
                />
              )}
              <SegmentedField
                label="加载方式"
                value={preferences.posterLoadModes[scene.id]}
                options={IMAGE_LOAD_MODE_OPTIONS}
                onChange={mode => setPosterLoadMode(scene.id, mode)}
              />
              {sourceScene && (
                <SegmentedField
                  label="图片尺寸"
                  value={preferences.posterImageSizes[sourceScene]}
                  options={IMAGE_SIZE_OPTIONS}
                  onChange={size => setPosterImageSize(sourceScene, size)}
                  columns={4}
                  hint="仅对 TMDB 图源生效，默认 w500；档位越小越省流量"
                />
              )}
            </div>
          </div>
        )
      })}

      <div className="panel-section">
        <div className="panel-section-head">
          <div className="panel-label" id="settings-model-label">策展模型</div>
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
        <div className="panel-label">身份</div>
        <IdentityField uid={uid} />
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
