/**
 * 可切换的策展模型。
 *
 * id 与服务端 cloud-functions/api/curate.js 里 PROVIDERS 的键一一对应，
 * 新增或改名必须两边同时改，否则服务端会回落到默认模型。
 * 真正的「厂商/模型」字符串只写在服务端，前端拿不到也无权指定。
 */
export interface ModelOption {
  id: string
  /** 设置里显示的短名，两列布局下不超过 8 个字符 */
  label: string
  /** 悬停说明：走哪家、能力差异 */
  note: string
}

export const MODELS: ModelOption[] = [
  { id: 'deepseek-v4-flash', label: 'DeepSeek', note: '平台内置，带推理，JSON 最稳' },
  { id: 'glm-4.5-flash', label: 'GLM-4.5', note: '智谱 4.5，速度与质量较均衡' },
  { id: 'glm-4-flash', label: 'GLM-4', note: '智谱 4 代 250414，最省 token' },
  { id: 'glm-4.6v-flash', label: 'GLM-4.6V', note: '智谱 4.6 视觉版' },
  { id: 'glm-4.7-flash', label: 'GLM-4.7', note: '智谱 4.7，较新的一代' },
  { id: 'glm-4.1v', label: 'GLM-4.1V', note: '智谱 4.1 视觉思考版' }
]

// 默认策展模型：智谱 GLM-4 Flash（免费档，走智谱直连通道）。
// 显式写 id，不再依赖数组顺序，避免调整列表时把默认值带跑。
export const DEFAULT_MODEL = 'glm-4-flash'

/** 旧版本存的是 makers / zhipu，读取时映射到新 id，不让老用户丢偏好。 */
const LEGACY_MODEL: Record<string, string> = {
  makers: 'deepseek-v4-flash',
  zhipu: 'glm-4.5-flash'
}

export function resolveModelId(value: unknown): string {
  if (typeof value === 'string') {
    if (MODELS.some(model => model.id === value)) return value
    if (LEGACY_MODEL[value]) return LEGACY_MODEL[value]
  }
  return DEFAULT_MODEL
}

export function modelLabel(id: string): string {
  return MODELS.find(model => model.id === id)?.label ?? id
}
