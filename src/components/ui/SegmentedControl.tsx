'use client'

import { useId, type ReactNode } from 'react'

/** 通用分段选择控件：主题 / 图源 / 加载方式 / 尺寸共用。 */
export function SegmentedControl<T extends string>({
  labelledBy,
  value,
  options,
  onChange,
  columns = 2
}: {
  labelledBy: string
  value: T
  options: readonly { value: T; label: string; indicator?: ReactNode }[]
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
          {option.indicator}
        </button>
      ))}
    </div>
  )
}

/** 独立成段的设置项（如外观）。 */
export function SegmentedOption<T extends string>({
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

/** 分组内的子选项行：同一标题下多个维度（图源 / 加载方式 / 尺寸）。 */
export function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
  columns
}: {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
  columns?: number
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
    </div>
  )
}
