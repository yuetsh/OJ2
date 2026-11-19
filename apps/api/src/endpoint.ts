/**
 * 按接口表注册路由。键、约定和前端那一侧见契约 `packages/contract/src/endpoints.ts`。
 *
 *   const route = endpoints(labelingRoutes)
 *   route('GET /labelings/:id', optionalAuth, async (c, ok) => {
 *     if (!found) return failure(c, 404, 'labeling-not-found', '这一节不存在')
 *     return ok({ ... })          // 形状不对就是编译错误，多一个字段也不行
 *   })
 *
 * handler 只能回 `ok()` 或 `failure()` 造的响应（接口表里标了 RawResponse 的除外，那种自己
 * `new Response`），所以「回了个别的形状」在编译期就过不去，不必再写 `satisfies XxxType`。
 * 多字段也不行，不管多深、是不是字面量（见下面 NoExtraKeys）。
 *
 * 后台的路由器挂在 `/api/admin` 下：`endpoints(adminXxxRoutes, '/admin')`，键照样写全
 * （`'GET /admin/labelings'`），注册时去掉前缀 —— 键就是前端请求的那个地址，两边一字不差。
 *
 * `check:routes` 认这种写法（`route('方法 路径'` 要写成字面量，别拼）。
 */
import type { EndpointKey, EndpointPath, EndpointResponse, RawResponse } from '@oj2/contract'
import type { Context, Hono, MiddlewareHandler } from 'hono'

import type { AppEnv } from './auth/middleware'
import type { Failure } from './http'

declare const okBrand: unique symbol
/** `ok()` 回的响应，类型上带着这个接口的出参 */
export type Ok<T> = Response & { readonly [okBrand]: T }

type Prefix = '' | '/admin'
type KeyUnder<P extends Prefix> = P extends '' ? EndpointKey : Extract<EndpointKey, `${string} ${P}/${string}`>
type RoutePath<K extends EndpointKey, P extends Prefix> = EndpointPath<K> extends `${P}${infer Rest}` ? Rest : never

type Reply<K extends EndpointKey> = EndpointResponse<K> extends RawResponse ? Response : Ok<EndpointResponse<K>> | Failure

/**
 * 出参不许比约定多字段，**任意深度**。TS 自己只对直接写出来的对象字面量查多余字段：
 * `ok(rows.map(serialize))` 里 serialize 多回一个字段它不报（结构类型），后台公告列表就是这么把
 * 8MB 正文漏发下去的。这里把实际数据里约定没有的键映射成 `{ __EXTRA_KEY__: 键名 }`，对不上就是
 * 编译错误，报错信息里搜 `__EXTRA_KEY__` 就知道多了哪个键。
 *
 * - 约定是联合类型时，键只要在任一成员里有就算对（不精确，但不误报）
 * - `Record<string, …>` 这种索引签名的键不查：键是数据决定的（题目模板按语言），类型上说不清
 * - 约定那一层是 unknown / 非对象时整层放行（JSONB 原文的形状真相在写入侧，见 CLAUDE.md）
 */
type Leaf = string | number | boolean | bigint | symbol | null | undefined | Date
type AnyKey<S> = S extends object ? keyof S : never
type AnyValue<S, Key> = S extends object ? (Key extends keyof S ? S[Key] : never) : never
type ArrayItem<S> = S extends readonly (infer Item)[] ? Item : never
type NoExtraKeys<S, T> = T extends Leaf
  ? T
  : T extends readonly (infer Item)[]
    ? [ArrayItem<S>] extends [never]
      ? T
      : NoExtraKeys<ArrayItem<S>, Item>[]
    : T extends object
      ? [Extract<S, object>] extends [never]
        ? T
        : {
            [Key in keyof T]: string extends Key
              ? T[Key]
              : number extends Key
                ? T[Key]
                : Key extends AnyKey<S>
                  ? NoExtraKeys<AnyValue<S, Key>, T[Key]>
                  : { __EXTRA_KEY__: Key }
          }
      : T

type Handler<E extends AppEnv, K extends EndpointKey, P extends Prefix> = (
  c: Context<E, RoutePath<K, P>>,
  ok: <D extends EndpointResponse<K>>(data: D & NoExtraKeys<EndpointResponse<K>, D>, status?: 200 | 201) => Ok<EndpointResponse<K>>,
) => Reply<K> | Promise<Reply<K>>

/** 键一律是「方法 空格 路径」，接口表的类型已经保证了 */
function splitKey(key: string) {
  const space = key.indexOf(' ')
  return { method: key.slice(0, space), path: key.slice(space + 1) }
}

/**
 * E 跟着路由器走：比赛那几个路由器是 Hono<ContestEnv>，requireContestAccess 放进去的 contest
 * 在 handler 里 `c.get('contest')` 直接拿得到。中间件既可以是这个路由器自己的，也可以是通用的
 * （requireAuth 这些是 MiddlewareHandler<AppEnv>）
 */
export function endpoints<E extends AppEnv = AppEnv, P extends Prefix = ''>(router: Hono<E>, prefix: P = '' as P) {
  type Middleware = MiddlewareHandler<E> | MiddlewareHandler<AppEnv>
  return function route<K extends KeyUnder<P>>(key: K, ...handlers: [...Middleware[], Handler<E, K, P>]) {
    const { method, path } = splitKey(key)
    if (!path.startsWith(prefix)) throw new Error(`${key} 不在 ${prefix} 底下`)
    const middlewares = handlers.slice(0, -1) as MiddlewareHandler<E>[]
    const handler = handlers[handlers.length - 1] as Handler<E, K, P>
    const final: MiddlewareHandler<E> = async (c) =>
      handler(c as Context<E, RoutePath<K, P>>, (data, status = 200) => c.json({ data }, status) as unknown as Ok<EndpointResponse<K>>)
    // Hono 的 on() 重载按处理器个数展开，展开数组对不上任何一条；运行时就是 (方法, 路径, ...处理器)
    const on = router.on.bind(router) as unknown as (method: string, path: string, ...handlers: MiddlewareHandler<E>[]) => void
    on(method, path.slice(prefix.length) || '/', ...middlewares, final)
  }
}
