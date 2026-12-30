/**
 * 设置里可切换的 AI 搜索模型。
 *
 * id 与服务端 cloud-functions/_lib/models.js 的 AI_MODELS 键一一对应；
 * 真正的厂商、模型串、网关地址与密钥只写在服务端，前端只传 id。
 * 设置里只保留两个免费模型，默认 GLM-4-Flash（智谱直连）。
 */
export interface ModelOption {
  id: string
  /** 设置里显示的短名，两列布局下不超过 10 个字符 */
  label: string
  /** 悬停说明：走哪家、特点 */
  note: string
}

export const MODELS: ModelOption[] = [
  { id: 'glm-4-flash', label: 'GLM-4-Flash', note: '智谱 GLM-4-Flash，默认，响应快' },
  { id: 'deepseek-flash', label: 'DeepSeek Flash', note: 'EdgeOne Makers 内置免费模型，纠错更准' }
]

/** 默认模型显式声明，避免调整列表顺序把默认值带跑。 */
export const DEFAULT_MODEL = 'glm-4-flash'

/** 旧版本/旧试装存过的 id 映射到现在的两个模型，避免老用户偏好丢失。 */
const LEGACY_MODEL: Record<string, string> = {
  makers: 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  '@makers/deepseek-flash': 'deepseek-flash',
  zhipu: 'glm-4-flash',
  'glm-4-flash-250414': 'glm-4-flash',
  'glm-4-flash-latest': 'glm-4-flash'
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
