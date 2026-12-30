/**
 * AI 搜索模型白名单（唯一事实来源）。
 *
 * 设置里只允许在 `glm-4-flash` 与 `deepseek-flash` 之间切换；真正的厂商、模型串、
 * 网关地址和密钥环境变量只写在服务端，前端只能传 id，密钥永不下发。
 *
 * 两个模型都走免费通道：
 *  - glm-4-flash    → 智谱直连（ZHIPU_API_KEY）
 *  - deepseek-flash → EdgeOne Makers 内置免费模型（MAKERS_MODELS_KEY）
 */

export const AI_CHANNELS = {
  zhipu: {
    url: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    keyEnv: 'ZHIPU_API_KEY'
  },
  makers: {
    url: 'https://ai-gateway.edgeone.link/v1/chat/completions',
    keyEnv: 'MAKERS_MODELS_KEY'
  }
}

export const AI_MODELS = {
  'glm-4-flash': {
    channel: 'zhipu',
    model: 'glm-4-flash',
    label: 'GLM-4-Flash'
  },
  'deepseek-flash': {
    channel: 'makers',
    model: '@makers/deepseek-flash',
    label: 'DeepSeek Flash'
  }
}

export const AI_MODEL_IDS = Object.keys(AI_MODELS)
export const DEFAULT_AI_MODEL = 'glm-4-flash'

/** 非法/缺失 id 一律回落默认模型，绝不由请求体决定厂商或地址。 */
export function resolveAiModelId(value) {
  return typeof value === 'string' && Object.hasOwn(AI_MODELS, value) ? value : DEFAULT_AI_MODEL
}

export function aiModelConfig(id) {
  return AI_MODELS[resolveAiModelId(id)]
}

export function aiRequestModel(id) {
  return aiModelConfig(id).model
}

export function aiChannel(id) {
  return AI_CHANNELS[aiModelConfig(id).channel]
}

export function aiKeyOf(id, env) {
  return env?.[aiChannel(id).keyEnv] ?? ''
}

export function aiConfigured(id, env) {
  return Boolean(aiKeyOf(id, env))
}
