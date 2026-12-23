# CLAUDE.md

## Project Overview

**OJ2 的前端**（`apps/web`）：Vue 3 + TypeScript，Vite（Rolldown 内核）、Naive UI、Pinia、
Vue Router。后端在 `../api`，前后端共用的契约在 `../../packages/contract`。

**浏览器基线是 Chrome 105**（机房部分电脑那一档，其余更新 —— 按最低那档定基线）：

- **`@vitejs/plugin-legacy` 留着，别删**：vite 8 的默认构建 target 是 `chrome111`，比 105 高。
  这个插件同时把 `build.target` 压到 `es2020/chrome105`、给现代产物补 core-js polyfill
  （`toSorted` / `Set` 运算 / 迭代器辅助那批是 Chrome 110+ 才有的）。`modernTargets` 不写，
  用插件自带的基线（`chrome>=105`），正好是这一档。polyfill 清单写死在 `vite.config.ts`，
  **升级前端依赖后重新审计**：先临时把 `modernPolyfills` 改成 `true`，再跑
  `DEBUG=vite:legacy bun run build` 才会打印探测到的全集（写死清单时它只回显清单）。
- **View Transitions 要 111，105 没有**，`darkTransition.ts` 的降级分支是真在用的。

- **PWA 只做「能装到主屏幕」+ 断网提示页**：`public/manifest.json`、`public/pwa/` 的图标、
  `public/sw.js`。**sw.js 刻意不缓存构建产物和接口**，只在页面导航断网时回 `offline.html` ——
  缓存了 index.html，push 部署后学生就拿不到新版。`offline.html` 必须自包含（断网时 SW 不接图片请求）。
  机房内网是 http，没有 serviceWorker，那边整个不生效。

## Commands

前端一般不单独起，`OJ2/` 根目录 `bun run dev` 会把 api + worker + web 一起拉起来。
只跑前端或要验证时：

```bash
bun run dev            # 只起前端 dev server（5173），后端得另外起
bun run type-check     # 类型检查。改完 .vue / .ts 必须跑这个
bun run build          # 生产构建
```

⚠️ **验证只认 `bun run type-check`**（TS 7.1 `tsc --runExternalCode` + Vue 官方的
`@vue/content-mapper`，配置在 `tsconfig.app.json` 的 `contentMappers`）。`tsc -p tsconfig.json` 会
**静默通过**——那个 tsconfig 是 `files: []` + references 的壳；漏了 `--runExternalCode` 则所有
`.vue` 都「找不到模块」；`vite build` 也不做类型检查。mapper 是 `node` 起的子进程，跑检查的机器要有 node。

mapper 查得很严：组件没声明的属性、`v-model` 写回的类型（`n-input-number` 清空回 `null`、
`n-checkbox-group` 回 `(string | number)[]`）都查。前者删掉多余属性，后者拆成
`:value` + `@update:value` 自己收窄（现成写法：`(v) => (x = v ?? x)`、`v.filter(守卫)`），
别加 `as`。它还在 4.0 alpha，钉的是精确版本，升级前先读它的 changelog。

格式化和 lint 的脚本、配置都在仓库根目录（见根目录 `CLAUDE.md`），本目录的 `vite.config.ts` 只管前端构建。

## Architecture

### Directory Structure

```
src/
├── shared/        # Cross-cutting concerns: layout, stores, composables, API
├── oj/            # User-facing features (problems, submissions, contests, etc.)
├── admin/         # Admin panel features
├── utils/         # Constants, types, HTTP client, helpers
├── routes.ts      # Route definitions (two top-level: ojs, admins)
├── main.ts        # App entry point
└── App.vue        # Root component with Naive UI theme setup
```

### Module Pattern

Each feature module (under `oj/` or `admin/`) typically has:
- 页面组件直接放模块根下（`problem/list.vue`、`problem/detail.vue`），**没有 `views/` 这一层**
- `components/` — feature-specific components
- `composables/` / `utils/` — 模块自己的组合式函数与纯函数（按需，不是每个模块都有）

API 调用不按模块分：学生端全在 `oj/api.ts`、后台全在 `admin/api.ts`、
跨端的（登录、资料、标签、验证码）在 `shared/api.ts`。

Shared logic lives in `shared/`（`store/`、`composables/`、`layout/`、`components/`、`api.ts`）。
多数文件头上有注释写它管什么。名字上看不出来的几处：

- `composables/useMermaid` — 渲染器是 pele，不是 mermaid
- `composables/darkTransition` — View Transitions，Chrome 111 以下走降级分支
- `composables/dark` — 全站共用的 `useDark`，自动导入时盖掉 VueUse 的同名函数
- `composables/collabDoc` + `store/collab` — 课堂求助的协作房间（Yjs）和求助队列
- `store/lesson` — 学生这节课要做的题；`composables/lessonUpdate` 收老师课上改题的推送
- `composables/leaveStudents` — 课堂任务的「请假」
- `store/myFlowchart` — 题面「你画的流程图」那张 A/S 图的 mermaid 源码

### Auto-Imports

Vue / Vue Router / Pinia / VueUse 的 API、Naive UI 的组件和 `useMessage` 这类组合式函数、
常用的 Naive UI 类型都是自动导入的，不用手写 import。完整清单看 `vite.config.ts` 的 `AutoImport`，
要用清单之外的 Naive UI 类型就加进去。

### Path Aliases

```
utils  →  ./src/utils
oj     →  ./src/oj
admin  →  ./src/admin
shared →  ./src/shared
```

只在 `tsconfig.app.json` 的 `paths` 里写一份，`vite.config.ts` 用 `resolve.tsconfigPaths`
直接读它 —— 加别名只改 tsconfig。

### HTTP Client

`utils/api.ts` — 薄薄一层 fetch 封装（没有 axios），前缀 `/api`，get / post / put / delete
四个方法。它剥掉后端的 `{ data }` 信封，调用方直接拿到业务数据；失败抛 `ApiError`。
dev 下由 `vite.config.ts` 的 proxy 转给后端。

**发请求用 `call('方法 路径', { path, query, body })`**（同在 `utils/api.ts`），
返回值、路径参数、请求体都跟着契约里的键走；不回 JSON 的（图片、下载）用 `endpointUrl` 拼地址。
键和约定见契约 `endpoints.ts`。

还剩两处故意留着 `api.get<T>()`：学生和后台的练习列表。前端的 `Exercise` 按题型收窄了 `data`，
契约里是 JSONB 原文（`Record<string, unknown>`），`call` 拿到的对不上、又不想 `as` 硬压；而
`exercise.data` 正是「什么该收紧」那节说的不在读出侧收的那种，所以就这么留着。
需要 `keepalive` 的（自学进度上报）走 `authFetch`。

登录态是 `Authorization: Bearer` 的 access token（15 分钟）+ refresh token，都在
localStorage，换 token 的逻辑全在 `utils/auth.ts`。**所有请求都从 `authFetch` 出门**
（`utils/api` 也是），要自己发 fetch（流式、`keepalive`、下载二进制）时用它代替裸
`fetch`，否则不带 token、也不会在 `token-expired` 时换一张重试。
WebSocket 的 token 借子协议带（浏览器设不了请求头），见契约 `WS_AUTH_PROTOCOL`。

### Contract guard (`utils/contract.ts`)

`@oj2/contract` 的 zod schema 是**前后端唯一的形状来源**，`utils/types.ts` 只做
`z.infer` 派生与少量前端专有的收窄（都写了理由）。

运行时闸门**只挂三处**：题目详情、提交详情、`shared/api.ts` 的用户资料 ——
原本就写了 `.parse()` 的那三条。留着它们的理由是**别抛错**，不是校验：

```ts
// 原来是 problemDetailSchema.parse(v) as Problem —— `as` 让校验白做，
// 而 parse 抛错会让整个题目页白屏
return contract("GET /problems/:id", problemDetailSchema, value)
```

失败时记一条控制台日志再**放行原始数据**，页面照常渲染。

**不要把它铺到更多端点上。** 试过一次（41 个），收益是 41 次 safeParse 加一条
没人读的 console.error：前后端同仓、共享同一份 schema，「后端改字段前端不知道」
`tsc` 已经抓了。

### 什么该收紧，什么不该

**JSONB 原文（`submission.info` / `statistic_info` / `exercise.data`）不在读出侧
校验。** 它们的形状真相在写入侧 —— 判题机、`services/exercise.ts`。在读出侧再收
一遍的结果实测过两次：

- `info` 按采样键集收紧后，124192 条提交里 9163 条（RE、TLE、MLE 全中）对不上，
  被 union 的空对象分支**静默剥成 `{}`**，管理员的测试点表格无声消失；
- `exercise.data` 按题型收紧后，一行脏数据让整条练习列表 500。

后端出参不 `parse`（见 `../api/CLAUDE.md`），所以收紧字段时 `tsc` 只查得出代码对不上；库里的
存量数据对不上，后端照样放行，前端就渲染错。**收紧任何字段之前，用 `docker/pull-prod.sh` 把生产库拉到
本机，拿全量数据跑一遍**，尤其要看**空值**而不只是键集合。细节在 `../../docs/contract.md`。

### 时间一律按东八区展示，不跟浏览器走

**显示时间走 `utils/functions.ts` 的 `parseTime()`；要日历部件走 `zonedParts()` /
`zonedYear()`。** 不要在组件里写 `new Date(x).getFullYear()` / `getMonth()` /
`getDate()` / `toLocaleDateString()` / `toLocaleTimeString()` —— 那些取的是
**浏览器本地**时区。机房电脑、学生手机平时都在东八区所以看不出来，但只要有人
（比如时区没设对的机房机器、或在外地的老师）从别的时区打开，同一张提交记录表就会
显示成另一个时间，和榜单、统计、成就里的日期对不上。

时区常量在契约 `@oj2/contract` 的 `TIME_ZONE_OFFSET_MINUTES`，和后端 `time.ts` 共用。
实现是「平移固定偏移 + 读 `getUTC*`」，不用 `Intl` 的时区选项：东八区没有夏令时，
纯算术在表格里逐格调用也不费事，和后端 `time.ts` 算得一模一样。

**`n-date-picker` 绑时间戳时要平移**：Naive 的日期选择器按浏览器本地时区渲染、没有
`timezone` 属性，所以绑定值走 `toPickerValue()`，取回来走 `fromPickerValue()`
（例子：`admin/contest/detail.vue`）。绑 `formatted-value` 文本的不经过时区，不用平移
（例子：`admin/task/components/LessonEditModal.vue`）。显示时间不要用这对函数。

### Key Utilities

- `utils/constants.ts` — Judge status codes, language IDs, difficulty levels, contest types
- `utils/types.ts` — 契约类型的派生与前端专有收窄（不是手写的一份平行类型）
- `utils/contract.ts` — 运行时契约闸门，见上
- `utils/functions.ts` — `parseTime` / `zonedParts` / `zonedYear`（东八区时间口径，见上）、
  `duration`、压缩与剪贴板等杂项
- `shared/richText.ts` — 后台富文本（`shared/components/TextEditor.vue`，Tiptap）的扩展配置。
  库里是 wangEditor 时代的 HTML，Tiptap 认不出的东西打开再保存就悄悄没了 —— **动扩展之前
  拿全量存量内容做一遍往返比对**（HTML → Tiptap → HTML，再过 markdown-it 比学生看到的），
  图片尺寸、缩进那两个补丁就是这么比出来的

### Environment Variables

Variables prefixed with `PUBLIC_` are injected at build time，声明在 `src/env.d.ts`。
Env files: `.env`（本机）、`.env.production`（服务器）、`.env.staging` / `.env.test`（机房）。

| Variable | Purpose |
|---|---|
| `PUBLIC_ENV` | 环境角标：`test` → 「测试版」，`dev` → 「开发版」，其余不显示 |
| `PUBLIC_CODE_URL` | 代码分享服务（提交详情、题目页的「分享」） |
| `PUBLIC_ICONIFY_URL` | Iconify 图标源，不设则走公共 CDN。线上写同源路径 `/iconify`（按页面 origin 补全，Caddy 转给本站 `oj-iconify`）—— 机房内网出不了外网，别写成外网地址 |

后端地址**不在这里**：`utils/api.ts` 写死前缀 `/api`，dev 由 `vite.config.ts` 的
proxy 转给 3000，线上由 Caddy 同源伺服。

### Routing

Routes are defined in `src/routes.ts` with two root routes: `ojs` (user-facing) and `admins` (admin panel). Route meta fields used:
- `requiresAuth` — redirect to login if not authenticated
- `requiresSuperAdmin` — super admin only
- `requiresTeacherAdmin` — 老师及以上（`isTeacherOrAbove`）
- `requiresProblemPermission` — problem management access

### Real-time Features

- WebSocket via composable in `shared/composables/` for submission status updates
- Yjs over the `/ws/collab` channel for classroom help requests and collaborative
  code editing (students raise a hand, teachers join their editor). The server is a
  dumb relay — it authenticates, assigns rooms, and forwards frames without parsing
  them. See `../../docs/specs/2026-08-28-collab-help-request-design.md`.
