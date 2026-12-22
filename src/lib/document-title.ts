/**
 * 标签页标题的单一来源：服务端 metadata 与客户端共享。
 * 格式对齐 Netflix / YouTube——内容在前、品牌在后，这样书签、下载默认名、
 * 站内分享取到的都是当前正在看的影片，而不是站点默认标题。
 * 纯计算，不依赖 React / DOM，可被服务端组件与客户端组件同时引用。
 */

export const BRAND = '机佬TV'

/** 站点默认标题：列表页、片库、未进入详情时使用。 */
export const SITE_TITLE = `${BRAND} - 私人影视聚合平台`

/** 片名缺失或全是空白时退回站点标题，绝不产出「 - 机佬TV」这类残缺标题。 */
export function filmTitle(name?: string | null): string {
  const title = name?.replace(/\s+/g, ' ').trim().slice(0, 60)
  return title ? `${title} - ${BRAND}` : SITE_TITLE
}
