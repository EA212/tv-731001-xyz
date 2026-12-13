# KV 版观看历史（暂缓启用）

这里是**边缘函数 + KV** 的实现，目前不参与部署。线上跑的是
`cloud-functions/api/history.js`（Blob 版）。

## 为什么先不用它

KV 只能被 Edge Functions（V8）读取，Blob 目前只有 Node SDK，两者不在同一个运行时。
KV 账户暂时开不通，所以端点整体搬到了 Cloud Functions，存储换成 Blob。
协议、Cookie、限流、行格式与这里完全一致，前端没有改动。

## 数据是通用的

两个版本使用同一套 Key 和 Value，搬迁不需要转码：

| 项目 | 值 |
|---|---|
| 命名空间 / Store | KV 命名空间名任意；Blob 为 `jilaotv-history` |
| Key | `h_<UID>` |
| Value | 纯文本行，如 `N8\|3H\|0\|流浪地球2`，最多 200 行 |

## KV 开通后怎么切回来

1. 控制台 → 存储 → KV → 开通账户 → 创建命名空间。
2. 绑定到项目，**变量名必须是 `HISTORY_KV`**（代码取 `globalThis.HISTORY_KV`，
   不在 `context.env` 上）。
3. 搬迁数据：按 `h_<UID>` 逐个写入同名 Key，内容原样复制。对象不多时直接
   在控制台或临时脚本里做即可。
4. 把本目录的 `history.js` 放回 `edge-functions/api/history.js`。
5. **删除 `cloud-functions/api/history.js`**，否则两条路由同名，平台只会命中其中一个。
6. 重新部署。环境变量 `GATE_SECRET` 不需要改，两边读的是同一个项目变量。

## 路由与本地联调

- `/api/history` 由该函数接管，其余 `/api/*` 仍由 `cloud-functions` 的 Express 应用处理。
- 部署后若返回 404（说明被 Express 的 catch-all 抢走），把函数移到 `/history`，
  并同步修改 `src/lib/history/sync.ts` 的 `ENDPOINT`。
- 本地没有边缘 KV 运行时，用内存 Map 挂到 `globalThis.HISTORY_KV` 即可，
  接口签名与线上一致；验签、限流、行格式校验都能在本地跑通。
