/**
 * 上游客户端：同一个模型 id，按 channel 决定发往哪个地址、用哪把密钥。
 * 前端永远只报 id，地址与密钥都收敛在这里。
 */

import { CHANNELS, PROVIDERS } from './models.js'

/** 真实发出去的模型串：直连智谱要用裸名，带 zai/ 前缀会 404。 */
export function requestModel(provider) {
  return provider.channel === 'zhipu' ? provider.direct : provider.model
}

export function channelOf(providerId) {
  return CHANNELS[PROVIDERS[providerId].channel]
}

export function keyOf(providerId, env) {
  return env?.[channelOf(providerId).keyEnv] ?? ''
}

export async function createClient(providerId, env, options = {}) {
  const channel = channelOf(providerId)
  // 延迟加载：依赖缺失或打包异常时只让这一路失败，不会把整个函数拖成 502
  const { default: OpenAI } = await import('openai')
  return new OpenAI({
    apiKey: env?.[channel.keyEnv] ?? '',
    baseURL: channel.baseURL,
    ...options
  })
}
