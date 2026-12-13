# 门禁（锁屏）

手势解锁 + HMAC 令牌。规则、传输、界面分层，全部收敛在这个目录；`src/middleware.ts` 只做分发。

## 开关

默认开启。构建时设置 `NEXT_PUBLIC_GATE_ENABLED=off` 即可整体关闭：

```bash
# 本地
echo 'NEXT_PUBLIC_GATE_ENABLED=off' >> .env.local && npm run build

# 平台：项目 → 环境变量，加同名变量后重新部署
```

关闭后：

- middleware 不再校验 `jt` Cookie，站内页面直接放行；
- `/` 不再渲染锁屏，307 跳到 `/jilaotv`（有合法 `next` 则按 `next` 跳）；
- `/api/unlock` 返回 404，锁屏相关的客户端代码不会加载。

取值 `off` / `false` / `0` / `no` 视为关闭，其余（含未设置）视为开启。

这是**编译期常量**，改完必须重新构建部署才会生效。用 `NEXT_PUBLIC_` 前缀是为了让同一个值在构建时同时内联进 middleware 和客户端包，不会出现"前端关了、服务端还拦"。

## 目录

| 文件 | 职责 |
| --- | --- |
| `config.ts` | 唯一开关来源 `GATE_ENABLED` |
| `policy.ts` | 纯函数 `decideGate`：放行还是跳转、跳去哪；不碰 Next、不读写 Cookie |
| `middleware.ts` | 把决策翻译成响应，签发 / 校验 `jt` Cookie，处理 `/api/unlock` |
| `LockScreen.tsx` | 锁屏外壳：标题、解锁屏幕插槽、失败提示、跳转 |
| `gesture/GestureScreen.tsx` | 手势输入：连线、命中、回调；不发请求 |
| `gesture/pattern.ts` | 模板与比对，纯函数 |
| `unlock.ts` | 客户端与门禁服务通信的唯一出口 |

令牌签名在 `src/lib/gate.ts`（与身份 Cookie 共用 `GATE_SECRET`），身份 Cookie 在 `src/lib/identity-cookie.ts`。

## 换一种解锁方式

实现 `UnlockScreenProps`（只有一个 `onUnlock`），传给外壳即可，不需要改门禁的其他部分：

```tsx
<LockScreen target={target} screen={PinScreen} />
```

`LockScreen` 不关心是手势、PIN 还是 WebAuthn；换令牌、失败提示、跳转都由外壳统一处理。
