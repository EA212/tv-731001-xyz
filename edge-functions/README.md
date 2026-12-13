# Edge Functions

## `/api/history`

观看历史云端备份。`GET` 读取、`PUT` 写入，服务端完成身份验签与 10 分钟限流。

### 上线前必须做

1. EdgeOne Makers 控制台 → 存储 → KV → 新建命名空间。
2. 绑定到本项目，**变量名必须是 `HISTORY_KV`** —— 代码通过这个全局变量取 KV 实例，写在 `context.env` 上取不到。
3. 环境变量 `GATE_SECRET` 与 Next 侧保持一致，否则 Cookie 签名验不过，接口会一直返回 401。

### 路由

`/api/history` 由边缘函数接管，其余 `/api/*` 仍由 `cloud-functions` 的 Express 应用处理。
部署后如果 `/api/history` 返回 404（说明被 Express 的 catch-all 抢走），把边缘函数移到
`/history`，并同步修改 `src/lib/history/sync.ts` 里的 `ENDPOINT`。

### 本地联调

沙盒没有边缘 KV 运行时，用内存 Map 挂到 `globalThis.HISTORY_KV` 即可，
接口签名与线上一致（见本地网关）。验签、限流、行格式校验都能在本地跑通。
