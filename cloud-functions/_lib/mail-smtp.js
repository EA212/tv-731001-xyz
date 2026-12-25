/**
 * 纯 Node 的 SMTP 客户端（隐式 TLS / 465），给「阿里企业邮箱免费版」发信用。
 * 不引第三方依赖（nodemailer 之类），只碰 node:net / node:tls / node:crypto——
 * Node Functions 运行时号称完整 Node 兼容性，能不能真开 socket 由 /api/probe?probe=smtp 裁决。
 *
 * 协议面刻意做窄：只支持 AUTH LOGIN + 单收件人 + UTF-8 头编码，
 * 这是本站唯一需要的形态；将来要 STARTTLS 再加，不留半吊子分支。
 */

import { randomBytes } from 'node:crypto'
import { connect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'

const GREETING_TIMEOUT_MS = 10_000
const CMD_TIMEOUT_MS = 12_000
const DATA_TIMEOUT_MS = 20_000
/** 整个发信流程（连接→QUIT）的硬上限，给云函数的运行时长留余量。 */
export const SMTP_TOTAL_TIMEOUT_MS = 45_000

/** RFC 5322 日期（固定英文，不受服务器 locale 影响）。 */
function rfc2822(date) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const pad = value => String(value).padStart(2, '0')
  return `${days[date.getUTCDay()]}, ${pad(date.getUTCDate())} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`
}

/** 非 ASCII 的显示名/主题按 RFC 2047 编码（B 段），ASCII 原样返回。 */
function encodeHeaderWord(text) {
  if (!/[^\x20-\x7E]/.test(text)) return text
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`
}

/** 头部地址：去 CR/LF 防注入。 */
function headerAddress(displayName, address) {
  const alias = displayName ? `${encodeHeaderWord(displayName)} ` : ''
  return `${alias}<${String(address).replace(/[\r\n"]/g, '')}>`
}

/** 正文点填充：行首的 `.` 翻倍（RFC 5322 §4.5.2）。 */
function dotStuff(text) {
  return text.replace(/^\./gm, '..')
}

function buildRawMessage(cfg, message) {
  const domain = (String(cfg.from).split('@')[1] || 'mail.local').replace(/[\r\n"]/g, '')
  const headers = [
    `From: ${headerAddress(cfg.alias || '机佬TV', cfg.from)}`,
    `To: <${String(message.to).replace(/[\r\n<>]/g, '')}>`,
    `Subject: ${encodeHeaderWord(message.subject)}`,
    `Date: ${rfc2822(new Date())}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64'
  ]
  const body = Buffer.from(message.html || message.text || '', 'utf8').toString('base64')
  // base64 按 76 列折行，兼容严格的服务端行长限制
  const folded = body.replace(/(.{76})/g, '$1\r\n')
  return `${headers.join('\r\n')}\r\n\r\n${folded}`
}

function openTls(host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = tlsConnect({ host, port, servername: host }, () => {
      clearTimeout(timer)
      resolve(socket)
    })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error(`TLS 连接超时 ${host}:${port}`))
    }, timeoutMs)
    socket.once('error', err => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

/** 行缓冲的 SMTP 客户端：readLine() 收一条回复，cmd() 发送并等待。 */
class SmtpClient {
  constructor(socket, label) {
    this.socket = socket
    this.label = label
    this.buffer = ''
    this.wake = null
    this.closed = false
    this.error = null
    socket.setNoDelay(true)
    socket.on('data', data => {
      this.buffer += data.toString('utf8')
      this.wake?.()
    })
    socket.on('close', () => {
      this.closed = true
      this.wake?.()
    })
    socket.on('error', err => {
      this.error = err
      this.wake?.()
    })
  }

  /** 读取一行原始回复（不管续行标志）；聚合判断在 readLine/expectReply/readReply 里各自处理。 */
  async readLine(timeoutMs) {
    for (;;) {
      const index = this.buffer.indexOf('\r\n')
      if (index !== -1) {
        const line = this.buffer.slice(0, index)
        this.buffer = this.buffer.slice(index + 2)
        return line
      }
      if (this.error) throw this.error
      if (this.closed) throw new Error(`${this.label}: 连接被服务端断开`)
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.wake = null
          reject(new Error(`${this.label}: 等待回复超时`))
        }, timeoutMs)
        this.wake = () => {
          clearTimeout(timer)
          this.wake = null
          resolve()
        }
      })
    }
  }

  /** 读取一条完整 SMTP 回复（`250-` 续行聚合返回，EHLO 能力列表在续行里）。 */
  async readReply(timeoutMs) {
    let full = ''
    for (;;) {
      const line = await this.readLine(timeoutMs)
      full += (full ? '\n' : '') + line
      if (line[3] !== '-') break
    }
    return full
  }

  /** 只读回复（DATA 正文由调用方自行写入后使用）。 */
  async expectReply(expect, timeoutMs = CMD_TIMEOUT_MS) {
    const full = await this.readReply(timeoutMs)
    const code = Number(full.slice(0, 3))
    if (code !== expect) {
      throw new Error(`${this.label}: 期望 ${expect}，收到 ${full.slice(0, 60)}`)
    }
    return full
  }

  async cmd(text, expect, timeoutMs = CMD_TIMEOUT_MS) {
    this.socket.write(`${text}\r\n`)
    return this.expectReply(expect, timeoutMs)
  }
}

/** 走 EHLO → AUTH LOGIN → MAIL → RCPT → DATA → QUIT 的完整发信流程。 */
export async function sendViaSmtp(cfg, message) {
  // 写死主通道：阿里企业邮箱 SMTP over 465（587 出口被挡、25 易判垃圾，均为实测结论）
  const host = 'smtp.qiye.aliyun.com'
  const port = 465
  let socket
  try {
    socket = await openTls(host, port, GREETING_TIMEOUT_MS)
    const client = new SmtpClient(socket, 'smtp')

    await client.expectReply(220, GREETING_TIMEOUT_MS)

    let hello
    try {
      hello = await client.cmd(`EHLO ${host}`, 250)
    } catch {
      hello = await client.cmd(`HELO ${host}`, 250)
    }
    // 阿里邮箱的能力行写法是 `AUTH=PLAIN LOGIN ...`（带等号），标准写法是 `AUTH PLAIN LOGIN`，都要认
    if (!/AUTH[= ][^\r\n]*LOGIN/i.test(hello)) {
      // 服务器没 advertised AUTH LOGIN：多半是「三方客户端登录」未开启
      throw new Error('smtp: 服务器未提供 AUTH LOGIN（检查三方客户端开关）')
    }

    await client.cmd('AUTH LOGIN', 334)
    await client.cmd(Buffer.from(cfg.user, 'utf8').toString('base64'), 334)
    await client.cmd(Buffer.from(cfg.pass, 'utf8').toString('base64'), 235)

    await client.cmd(`MAIL FROM:<${cfg.from}>`, 250)
    await client.cmd(`RCPT TO:<${message.to}>`, 250)
    await client.cmd('DATA', 354, DATA_TIMEOUT_MS)

    socket.write(`${dotStuff(buildRawMessage(cfg, message))}\r\n.\r\n`)
    await client.expectReply(250, DATA_TIMEOUT_MS)

    await client.cmd('QUIT', 221).catch(() => {})
    return { ok: true, provider: 'smtp', id: '' }
  } catch (error) {
    console.error('[mail] smtp 失败:', String(error?.message || error).slice(0, 160))
    return { ok: false, reason: /超时|timeout/i.test(String(error?.message)) ? 'timeout' : 'rejected' }
  } finally {
    socket?.destroy()
  }
}

/** 只做 TCP 连接（probe 用，不发消息、不认证）。 */
export function tcpConnectProbe(host, port, timeoutMs = 8_000) {
  return new Promise(resolve => {
    const started = Date.now()
    const socket = connect({ host, port })
    const finish = result => {
      clearTimeout(timer)
      socket.destroy()
      resolve({ ...result, elapsedMs: Date.now() - started })
    }
    const timer = setTimeout(() => finish({ ok: false, error: 'timeout' }), timeoutMs)
    socket.once('connect', () => finish({ ok: true }))
    socket.once('error', err => finish({ ok: false, error: String(err.code || err.message || err).slice(0, 80) }))
  })
}

/** TCP + TLS 握手并读 220 banner（不做 AUTH，不接触凭据）。 */
export async function smtpTlsProbe(host, port, timeoutMs = 10_000) {
  const started = Date.now()
  let socket
  try {
    socket = await openTls(host, port, timeoutMs)
    const client = new SmtpClient(socket, 'probe')
    const banner = await client.readLine(timeoutMs)
    return { ok: banner.startsWith('220'), banner: banner.slice(0, 120), elapsedMs: Date.now() - started }
  } catch (error) {
    return { ok: false, error: String(error?.message || error).slice(0, 120), elapsedMs: Date.now() - started }
  } finally {
    socket?.destroy()
  }
}
