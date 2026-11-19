/**
 * 检查有没有路由被先注册的同形路由「吃掉」。
 *
 *   bun run --filter '@oj2/api' check:routes
 *
 * ## 为什么需要这个
 *
 * **Hono 按注册顺序匹配，不是静态优先**（已实测确认，别凭直觉假设）。所以
 *
 *     problemRoutes.get("/problems/:id", …)      // 先注册
 *     problemRoutes.get("/problems/random", …)   // 永远进不去
 *
 * 第二条不会报错、不会警告，只是静默走进第一条的 handler，然后因为 "random"
 * 不是合法 id 而返回 404 或者一堆看不懂的结果。阶段 4 真实发生过一次：
 * 两个教师用的分析端点被 `/problems/:id` 吃掉，评审时才发现。
 *
 * 加路由时顺手跑一下，比事后靠人眼在两百来条路由里看出顺序问题可靠。
 *
 * 局限：靠正则读源码，只认 `xxxRoutes.get('字面量', …)` 这种写法（单双引号都认），
 * 以及 `xxxRoutes.route('字面量', 子路由)` 的嵌套挂载（按挂载位置展开）。
 * 动态拼出来的路径看不见 —— 但本仓库没有那种写法，加的时候请保持。
 */

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SRC = resolve(import.meta.dir, '..')

interface Route {
  method: string
  path: string
  file: string
  /** 走接口表注册的（endpoint.ts） */
  typed: boolean
}

function walk(dir: string, out: string[] = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (entry.endsWith('.ts')) out.push(path)
  }
  return out
}

/** 先注册的 pattern 会不会把后注册的 target 吃掉 */
export function shadows(pattern: string, target: string) {
  const a = pattern.split('/').filter(Boolean)
  const b = target.split('/').filter(Boolean)
  if (a.length !== b.length) return false
  let usedParam = false
  for (let i = 0; i < a.length; i++) {
    const seg = a[i]!
    const other = b[i]!
    if (seg.startsWith(':')) {
      // 参数段吃得掉任何字面量段；两边都是参数说明本来就是同一条，不算遮蔽
      if (other.startsWith(':')) continue
      usedParam = true
      continue
    }
    if (seg !== other) return false
  }
  return usedParam
}

function collect(): Route[] {
  const routerFile = new Map<string, string>()
  for (const file of walk(SRC)) {
    for (const m of readFileSync(file, 'utf8').matchAll(/export const (\w+) = new Hono/g)) {
      routerFile.set(m[1]!, file)
    }
  }

  const routesOf = (router: string, prefix: string): Route[] => {
    const file = routerFile.get(router)
    if (!file) return []
    const text = readFileSync(file, 'utf8')
    // 直接注册的路由和嵌套挂载（`router.route("/", child)`）放在一起按出现位置排序：
    // 子路由挂在哪个位置，它的路由就在哪个位置参与匹配
    // 接口表的写法（endpoint.ts）：`const route = endpoints(xxxRoutes, '/admin')` 之后
    // `route('GET /admin/xxx', …)`，键里的路径带着前缀，注册时去掉
    const typed = new RegExp(`const (\\w+) = endpoints\\(${router}(?:\\s*,\\s*['"]([^'"]*)['"])?\\)`).exec(text)
    const routeFn = typed?.[1]
    const keyPrefix = typed?.[2] ?? ''
    const alternatives = [
      `${router}\\.(get|post|put|delete|patch)\\(\\s*['"]([^'"]+)['"]`,
      `${router}\\.route\\(\\s*['"]([^'"]*)['"]\\s*,\\s*(\\w+)\\s*\\)`,
      routeFn ? `\\b${routeFn}\\(\\s*['"](GET|POST|PUT|DELETE|PATCH) ([^'"]+)['"]` : null,
    ].filter(Boolean)
    const pattern = new RegExp(alternatives.join('|'), 'g')
    return [...text.matchAll(pattern)].flatMap((m): Route[] => {
      if (m[4]) return routesOf(m[4], prefix + m[3]!)
      const typedRoute = m[5] !== undefined
      const method = typedRoute ? m[5]! : m[1]!.toUpperCase()
      const raw = typedRoute ? m[6]!.slice(keyPrefix.length) : m[2]!
      return [
        {
          method,
          path: (prefix + raw).replace(/\/+/g, '/').replace(/\/$/, '') || '/',
          file: file.replace(SRC + '/', ''),
          typed: typedRoute,
        },
      ]
    })
  }

  // 挂载顺序就是匹配顺序，所以必须按 index.ts 里出现的先后来摊平
  const index = readFileSync(join(SRC, 'index.ts'), 'utf8')
  const adminIndex = readFileSync(join(SRC, 'routes/admin/index.ts'), 'utf8')
  const adminMounts = [...adminIndex.matchAll(/\.route\(\s*['"]([^'"]*)['"]\s*,\s*(\w+)\s*\)/g)]

  const all: Route[] = []
  for (const m of index.matchAll(/app\.route\(\s*['"]([^'"]+)['"]\s*,\s*(\w+)\s*\)/g)) {
    const [, prefix, router] = m
    if (router === 'adminRoutes') {
      for (const a of adminMounts) all.push(...routesOf(a[2]!, prefix! + a[1]!))
    } else {
      all.push(...routesOf(router!, prefix!))
    }
  }
  return all
}

const routes = collect()
const hits: [Route, Route][] = []
for (let i = 0; i < routes.length; i++) {
  for (let j = i + 1; j < routes.length; j++) {
    if (routes[i]!.method !== routes[j]!.method) continue
    if (shadows(routes[i]!.path, routes[j]!.path)) hits.push([routes[i]!, routes[j]!])
  }
}

console.log(`按注册顺序检查了 ${routes.length} 条路由`)

// 接口表里的键都得有人注册：前端照着表发请求，表里有、后端没有就是 404。
// 键是契约里的类型，运行时拿不到，所以照样读源码（各领域文件里 `'方法 路径': {` 这样的行）
const CONTRACT = resolve(SRC, '../../../packages/contract/src')
const contractKeys = walk(CONTRACT).flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(/^\s*'((?:GET|POST|PUT|DELETE|PATCH) \/[^']*)': \{/gm)].map((m) => m[1]!),
)
const registered = new Set(routes.filter((r) => r.typed).map((r) => `${r.method} ${r.path.replace(/^\/api/, '')}`))
const orphans = contractKeys.filter((key) => !registered.has(key))
const typedCount = routes.filter((r) => r.typed).length
const untyped = routes.filter((r) => !r.typed)
console.log(`接口表：${routes.length} 条路由里 ${typedCount} 条从接口表注册`)

if (hits.length === 0 && orphans.length === 0 && untyped.length === 0) {
  console.log('✓ 没有路由被遮蔽，接口表里的键都注册了')
  process.exit(0)
}
for (const r of untyped) {
  console.log(`\n⚠ ${r.method} ${r.path}  （${r.file}）没走接口表：改成 endpoints(...) 的 route('方法 路径', …)，约定写进契约`)
}
for (const key of orphans) {
  console.log(`\n⚠ 接口表里有 ${key}，后端没有用这个键注册（endpoints(...) 的 route）`)
}
for (const [first, second] of hits) {
  console.log(`\n⚠ ${second.method} ${second.path}  （${second.file}）`)
  console.log(`   进不去：被先注册的 ${first.method} ${first.path} 吃掉（${first.file}）`)
  console.log(`   改法：把它挪到那条之前注册，或换一个不同形的路径`)
}
process.exit(1)
