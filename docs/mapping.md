# 映射规则：Magpie → T3 Code

本文说明 Magpie 的账号和额度窗口如何变成 T3 Code 能显示的账号与进度条。实现位于 `src/hub/mapping.ts`。

## 账号映射

| Magpie `provider` | auth-files `provider` | 卡片主标签（`email`） | plan | usage 结构 |
|---|---|---|---|---|
| `claude` | `claude` | `user` | T3 写死 `Claude Subscription` | Claude：5h / 7d / scoped |
| `codex` | `codex` | `user` | `plan_type`（如 `plus`） | Codex：primary / secondary |
| 其他（`cursor`、`qoder`、`qoder-cn`、`workbuddy-ai`、`antigravity`……） | `claude`（`disabled: true`，由 Claude 账号承载） | — | — | 每个使用中的池 / 窗口成为承载账号的一行 `Weekly · <供应商> · <窗口>` |
| `kind: "balance"` 且无窗口 | — | — | — | 不返回（disabled） |
| 无任何带 `used` 的窗口 | — | — | — | 不返回（disabled） |
| `lapsed` 非空 | — | — | — | 不返回（disabled） |

`id` 规则：

```text
provider/user                       # 有 user
provider/name                       # 无 user（如 DeepSeek）
provider/~<fingerprint>             # 无 user 且无 name
provider/user~<fingerprint>         # 基础 key 重复时追加稳定指纹
provider/user~<fingerprint>#2       # 连指纹都相同时的最后兜底
```

`fingerprint` 是 `provider + name + user + plan + kind` 的 SHA-256 前 8 位。基础 key 重复时使用它而不是列表下标，因此 Magpie 调整账号顺序不会让 `auth_index` 指向另一个账号。只有两个账号在所有这些字段上都相同时，才退化到下标兜底。

`auth_index`：`sha256(基础 key + fingerprint)` 的前 24 位十六进制。它只取决于账号自身的字段，后来出现一个同 provider/user 的账号不会改变已有账号的 `auth_index`（`id` 会加上 `~fingerprint` 后缀，但 T3 带回的是 `auth_index`）。T3 把它当作不透明字符串，在 `api-call` 中原样带回。

## 窗口映射

### 原生 Claude 账号

| Magpie 窗口名 | T3 结果 |
|---|---|
| 恰为 `5 hours` / `5h` / `Session` | `Session` 进度条（`five_hour`） |
| 恰为 `7 days` / `7d` / `Week` / `Weekly` | `Weekly` 进度条（`seven_day`） |
| 其他（包括 `Weekly Opus` 这类模型级窗口） | `Weekly · <窗口名>` 进度条（`weekly_scoped`） |

只有**第一个**精确匹配的整体窗口会成为 `five_hour` / `seven_day`；同一账号里后续匹配的窗口（例如 `Weekly Opus`）会保留为 scoped 进度条，不会覆盖整体数值。

示例（真实 Magpie 数据，已脱敏）：

```text
Claude Code · user@example.com
  5 hours   11%   → Session 11%
  7 days    44%   → Weekly 44%
  Opus       7%   → Weekly · Opus 7%
```

### 原生 Codex 账号

| Magpie 窗口名 | T3 结果 |
|---|---|
| 5 小时窗口 | primary → `Session`（`limit_window_seconds: 18000`） |
| 7 天窗口 | secondary → `Weekly`（`limit_window_seconds: 604800`） |
| 通用 `Primary` / `Secondary`（没有精确 5h/7d 时） | primary / secondary |
| 其他窗口（如 `Credits`、`Weekly Opus`、`GPT-5 Hours Mini`、`Session (codex-mini)`） | 忽略（避免把模型级额度显示成账户级） |

示例：

```text
Codex · user@example.com
  5 hours   0%    → Session 0%
  7 days    100%  → Weekly 100%
  plan: plus      → ChatGPT Plus Subscription
  resets: 2       → 不显示 reset 按钮（Hub 不投放 credits）
```

### 非原生供应商与 Claude 周额度兜底

非原生账号**不单独出现在 T3 里**，而是挂到一个合成的 Claude 账号 “Magpie” 上（`HubAccount.riders`）。普通供应商每个账号一行 scoped 进度条；有 5 小时 / 7 天窗口的供应商（目前是 Antigravity）会按池分别展开，避免 5 小时额度和周额度只剩一个：

```text
Magpie                                    ← 承载账号（Claude 组里的一列，没有 Session/Weekly）
  Weekly · Claude Code        44%         ← 原生 Claude 周额度的兜底行
  Weekly · Cursor             89.5%       ← 每个供应商一行
  Weekly · Qoder              49.5%
  Weekly · Qoder CN · a@qq.com 46.5%      ← 同一供应商有多个账号时带上 user
  Weekly · Qoder CN · b@qq.com 34.0%
  Weekly · Antigravity · double@x.com · Gemini · 5 hours    97.8%
  Weekly · Antigravity · double@x.com · Gemini · 7 days     24.6%
  Weekly · Antigravity · tang@x.com · Gemini · 5 hours       0.0%
  Weekly · Antigravity · tang@x.com · Gemini · 7 days       77.2%
```

Antigravity 的窗口名形如 `Gemini · 5 hours` / `Claude & GPT · 7 days`。Hub 按最后一个 `·` 前的部分分池，按最后一个 `·` 后的部分识别 5 小时 / 7 天；同一账号里没有用量的池（例如从未使用的 `Claude & GPT`）不生成行，避免把真正在用的池挤出屏幕。所有池都是 0% 时保留第一个池，账号不会因此消失。

`Weekly · Claude Code` 不是非原生供应商，而是原生 Claude 周额度的镜像，原因见下一节。

原因在 T3 的额度页布局（web 端 `usageLimits` 模块）：

- 同一 driver 的所有账号组成一个池，**每个账号占一列**（`grid-template-columns: repeat(N, 1fr)`）；
- 每个窗口 id 一行（Claude 的行键是 `kind:id`，scoped 窗口 id 是 `seven_day_<display_name 的 slug>`）；
- 某账号没有该窗口时，那一格留空。

所以只要池里有多个账号，每条进度条最多只有 `1/N` 宽。把其他供应商都变成一个账号的行，而不是各占一列，Claude 组最多只有两列（你的 Claude 账号 + Magpie）。

为什么不挂在原生 Claude 账号上：T3 按 `driver + email` 把 hub 账号和它自己登录的账号合并，合并时**只保留 `checkedAt` 较新的那一份**（web 端 `usageLimits` 模块，`p = newer ? a : l`），`checkedAt` 是 T3 读取时的本地时间。挂在原生账号上时，T3 自己刷新 Claude 用量后它那份更新，挂着的行就整份消失，直到 hub 再次被读取（例如手动刷新）。Magpie 账号没有 email，不会和任何账号合并。

### 原生 Claude 周额度兜底

T3 的合并不是逐窗口合并，而是整份 `limits` 取 `checkedAt` 较新的那一份。T3 自己的 Claude 读数有时只有 `five_hour`（Session），这时它会连 hub 的 `seven_day` 一起盖掉，页面就只剩 5 小时额度。

为了绕开这个竞态，hub 把每个**可合并**的原生 Claude 账号的周窗口再镜像一行到不带 email、不参与合并的 “Magpie” 承载账号：

```text
Weekly · Claude Code        44%
```

- 原生账号本身仍然输出 `five_hour` / `seven_day`，镜像行只是兜底。
- 正常合并时页面上会同时出现 `Weekly` 和 `Weekly · Claude Code`，两者数值和重置时间相同。
- T3 自己的读数把 Weekly 盖掉时，`Weekly · Claude Code` 仍然显示。
- 只有带 `email` 的原生 Claude 账号才镜像（没有 email 就不会和 T3 的登录合并）；没有整体周窗口时不生成。
- 镜像只取 `7 days` / `Week` / `Weekly` 这类整体窗口，不取 `Weekly Opus` 这类模型级窗口。

规则：

- 承载账号：总是合成账号（`id: "Magpie"`，key `magpie/providers`，无 email）。原生 Claude 账号只映射自己的窗口。
- 被承载的账号在 auth-files 中 `disabled: true`，在 `/v1/hub/status` 中带 `carriedBy`。
- 有 `5 hours` / `7 days` 池的账号：每个使用中的池分别输出 **5 小时一行、7 天一行**（按 Magpie 的池顺序，5 小时在前）。不再合并成“最紧窗口”。
- 没有 5 小时 / 7 天池的账号：仍只取**用量最高**（最先耗尽）的窗口；用量相同时取 Magpie 顺序中的第一个。其余窗口不显示。
- 行名为供应商名（`account.name`）；同名账号多于一个时为 `<name> · <user>`。T3 按 slug 区分行，slug 冲突时追加 ` #2`。
- 带窗口的 5 小时 / 7 天行继续加上 ` · <窗口名>`，例如 `Antigravity · user@x.com · Gemini · 5 hours`；T3 会再补上 `Weekly · ` 前缀。
- 被承载账号有 `error` 且 `readAt` 缺失或超过 `maxStaleMs` 时，只去掉这一行，不影响承载账号。
- 百分比优先取 `used`；缺失时用 `100 - remaining`；再缺失时用 `amount / limit × 100`，裁剪到 0–100。
- 重置时间优先 `resetsAt`；没有则用该账号的 `readAt`（缺失时用快照的 `fetchedAt`）加 `resetSecs`；都没有就省略。**不会**用 api-call 的当前时间，否则旧快照里的倒计时会随每次轮询向后滑动。

代价：T3 把 scoped 行当作 7 天窗口画进度刻度，5 小时行和月度额度的刻度位置不准确（数值和重置时间文字是对的），行名前缀也仍是 `Weekly ·`。`windows` 不是数组或含 `null` 条目时按空/跳过处理。

## 禁用规则

Hub 不把以下账号放进 T3 的探测列表：

| 条件 | 原因 |
|---|---|
| `lapsed` 非空 | 登录已过期，数据不可信 |
| 没有任何可推导百分比的窗口（`used`、`remaining` 或 `amount` + `limit`），或窗口全部是 `text: true` 的说明文本 | T3 画不出进度条 |
| Codex 账号没有任何可映射的 5h/7d 或 Primary/Secondary 窗口 | 避免 T3 显示空卡片 |
| `kind: "balance"` 且无窗口 | 余额是文本，不是百分比 |

注意：**有 `error` 但仍有旧窗口**的账号不会被禁用。Magpie 可能暂时读不到上游，但旧窗口仍有参考价值。不过 `api-call` 只在该账号的 `readAt` 存在、且距现在不超过 `maxStaleMs` 时返回这些旧窗口；否则返回内层 `status_code: 503`。

## 为什么非原生账号要借用 Claude 适配器

T3 Code `0.1.7` 的 CLIProxyAPI usage source 在 `readAccounts` 中硬编码：

```ts
accounts.filter((account) =>
  !account.disabled && (account.provider === "codex" || account.provider === "claude")
)
```

并且：

- Claude 账号的 plan 写死为 `Claude Subscription`；
- Claude usage 支持 `five_hour`、`seven_day` 和任意数量的 `weekly_scoped`；
- Codex usage 只有 primary / secondary 两个桶。

因此：

- 非原生供应商挂在 Claude 账号下，作为 `Weekly · <供应商>` 行显示；
- 代价是它们出现在 Claude 分组里，前缀固定为 `Weekly ·`。

如果 T3 未来支持任意 `driver` 或自定义窗口类型，可以移除这层借用，直接映射成更准确的 driver 与窗口 kind。

## 可调整点

| 需求 | 修改位置 |
|---|---|
| 增加/修改窗口名匹配 | `src/hub/mapping.ts` 的 `canonicalSessionName()` / `canonicalWeekName()` |
| 改变账号 id / auth index | `accountKey()` / `stableHash()` |
| 改变 disabled 规则 | `authFileFor()` |
| 改变非原生账号的承载方式 | `attachCarrier()` 与 `claudeUsageFor()` |
| 改变 5 小时 / 7 天分池与展开规则 | `durationWindow()` 与 `riderDurationWindows()` |
| 改变返回给 T3 的窗口顺序 | `claudeUsageFor()` 的遍历顺序（当前保持 Magpie 顺序） |
| 暴露 reset credits | `usageFor()` 的 credits 分支 + `readAccount` 消费路径（需要 Magpie 支持） |

修改后至少运行：

```bash
bun test
bun run typecheck
bun run verify
```
