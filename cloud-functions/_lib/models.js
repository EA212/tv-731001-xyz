/**
 * 模型白名单：前端只能报一个 id，地址与模型串固定在服务端。
 * 前端若有权指定模型串或 baseURL，就能把请求引到别处、把密钥带走。
 *
 * 两条通道并存，按 channel 字段分流：
 * - makers：平台内置与官方登记的自费型号，统一走 Makers 网关，用 MAKERS_MODELS_KEY；
 * - zhipu：官方网关未登记的智谱免费型号，由本项目的函数直连，用 ZHIPU_API_KEY。
 *
 * 两个字段按模型能力区分，写错会直接 400：
 * - jsonMode：只有内置 deepseek 支持 response_format；
 * - thinking：GLM-4.5 / 4.6 / 4.7 支持关闭思维链，GLM-4 与 4.1V-Thinking 不支持。
 *
 * id 与 src/lib/models.ts 的 MODELS 一一对应，增删必须两边同时改。
 */

export const GATEWAY = 'https://ai-gateway.edgeone.link/v1'
export const MODEL_KEY_ENV = 'MAKERS_MODELS_KEY'

export const ZHIPU_GATEWAY = 'https://open.bigmodel.cn/api/paas/v4'
export const ZHIPU_KEY_ENV = 'ZHIPU_API_KEY'

export const NO_THINKING = { type: 'disabled' }

export const CHANNELS = {
  makers: { baseURL: GATEWAY, keyEnv: MODEL_KEY_ENV },
  zhipu: { baseURL: ZHIPU_GATEWAY, keyEnv: ZHIPU_KEY_ENV }
}

export const PROVIDERS = {
  'deepseek-v4-flash': {
    model: '@makers/deepseek-v4-flash',
    channel: 'makers',
    jsonMode: true,
    thinking: null
  },
  'glm-4.5-flash': {
    model: 'zai/glm-4.5-flash',
    direct: 'glm-4.5-flash',
    channel: 'zhipu',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4-flash': {
    model: 'zai/glm-4-flash-250414',
    direct: 'glm-4-flash-250414',
    channel: 'zhipu',
    jsonMode: false,
    thinking: null
  },
  'glm-4.6v-flash': {
    model: 'zai/glm-4.6v-flash',
    direct: 'glm-4.6v-flash',
    channel: 'zhipu',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4.7-flash': {
    model: 'zai/glm-4.7-flash',
    direct: 'glm-4.7-flash',
    channel: 'zhipu',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4.1v': {
    model: 'zai/glm-4.1v-thinking-flash',
    direct: 'glm-4.1v-thinking-flash',
    channel: 'zhipu',
    jsonMode: false,
    thinking: null
  }
}

// 默认策展模型：智谱 GLM-4 Flash（免费档，zhipu 直连通道）。
export const DEFAULT_PROVIDER = 'glm-4-flash'

/** 未知 id 一律回落默认，绝不让请求体决定去调哪一家。 */
export function resolveProvider(id) {
  return Object.hasOwn(PROVIDERS, id ?? '') ? id : DEFAULT_PROVIDER
}
