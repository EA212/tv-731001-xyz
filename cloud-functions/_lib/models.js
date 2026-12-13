/**
 * 模型白名单：前端只能报一个 id，地址与「厂商/模型」字符串固定在服务端。
 * 前端若有权指定模型串或 baseURL，就能把请求引到别处、把密钥带走。
 *
 * 全部走同一个 Makers 网关，格式就是官方文档里的「厂商/模型」：
 * - @makers/ 前缀是平台内置模型，用内置额度；
 * - zai/ 前缀是智谱 BYOK，厂商 key 在控制台绑定并由平台托管，
 *   代码里仍然只带 MAKERS_MODELS_KEY，不该出现任何厂商密钥。
 *
 * 两个字段按模型能力区分，写错会直接 400：
 * - jsonMode：只有内置 deepseek 支持 response_format；
 * - thinking：GLM-4.5 / 4.6 / 4.7 支持关闭思维链，GLM-4 与 4.1V-Thinking 不支持。
 *
 * id 与 src/lib/models.ts 的 MODELS 一一对应，增删必须两边同时改。
 */

export const GATEWAY = 'https://ai-gateway.edgeone.link/v1'
export const MODEL_KEY_ENV = 'MAKERS_MODELS_KEY'
export const NO_THINKING = { type: 'disabled' }

export const PROVIDERS = {
  'deepseek-v4-flash': {
    model: '@makers/deepseek-v4-flash',
    jsonMode: true,
    thinking: null
  },
  'glm-4.5-flash': {
    model: 'zai/glm-4.5-flash',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4-flash': {
    model: 'zai/glm-4-flash-250414',
    jsonMode: false,
    thinking: null
  },
  'glm-4.6v-flash': {
    model: 'zai/glm-4.6v-flash',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4.7-flash': {
    model: 'zai/glm-4.7-flash',
    jsonMode: false,
    thinking: NO_THINKING
  },
  'glm-4.1v': {
    model: 'zai/glm-4.1v-thinking-flash',
    jsonMode: false,
    thinking: null
  }
}

export const DEFAULT_PROVIDER = 'deepseek-v4-flash'

/** 未知 id 一律回落默认，绝不让请求体决定去调哪一家。 */
export function resolveProvider(id) {
  return Object.hasOwn(PROVIDERS, id ?? '') ? id : DEFAULT_PROVIDER
}
