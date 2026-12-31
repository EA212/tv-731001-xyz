/**
 * 机佬演员数据包本地解压兜底：/api/actors/[file]
 * 生产环境静态直出 public/actors/v1/*.br（edgeone.json 已配 Content-Encoding: br，浏览器原生解压）；
 * 本地 next start 对 public 静态文件不带该响应头，fetch 会拿到未解压的 brotli 字节，
 * 此时前端自动退回到这里，由 Node 解压后返回明文字节（不依赖浏览器 DecompressionStream，兼容 iOS 15.5）。
 */
import { readFile } from 'node:fs/promises'
import { brotliDecompressSync } from 'node:zlib'
import path from 'node:path'

export const runtime = 'nodejs'

const FILES = new Set(['core.br', 'names.br', 'aliases.br', 'detail.br', 'bio.br'])

export async function GET(_request: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params
  if (!FILES.has(file)) return new Response('Not Found', { status: 404 })
  try {
    const compressed = await readFile(path.join(process.cwd(), 'public', 'actors', 'v1', file))
    const raw = brotliDecompressSync(compressed)
    return new Response(new Uint8Array(raw), {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable'
      }
    })
  } catch {
    return new Response('Not Found', { status: 404 })
  }
}
