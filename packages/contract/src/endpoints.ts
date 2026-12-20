/**
 * 接口表：每个 HTTP 接口一个键，`'方法 路径'`，路径从 `/api` 之后算起、参数写成 `:name`，
 * 和 Hono 注册的写法一样。值是这个接口的约定：
 *
 * - `response`：成功时 `{ data }` 信封里的东西
 * - `body`：请求体（没有就不写）
 * - `query`：查询参数（没有就不写）。只约束前端怎么传，后端照旧自己读字符串
 *
 * 同一个键用三处：这里定约定、后端用它注册路由（`apps/api/src/endpoint.ts`，handler 只能经
 * `ok()` 回这个形状）、前端用它发请求（`apps/web/src/utils/api.ts` 的 `call`，路径参数、
 * 请求体、返回值都跟着键走）。原来前端是 `api.get<T>('路径')` 手配，路径拼错、T 配错 tsc 都不管。
 *
 * 各领域在自己的文件里写一个 `XxxEndpoints` 接口，再在下面 `Endpoints` 里并进来（`A & B & …`）。
 * 后端所有路由都从这里注册；`check:routes` 见到不走接口表的路由、或者表里有却没注册的键，都会报错。
 */
import type {
  AdminLearnEndpoints,
  AdminProblemSetEndpoints,
  AdminTutorialEndpoints,
  AdminAccountEndpoints,
  AdminAchievementEndpoints,
  AdminAnalyticsEndpoints,
  AdminAnnouncementEndpoints,
  AdminConfEndpoints,
  AdminTagEndpoints,
  AdminAiEndpoints,
  AdminContestEndpoints,
  AdminProblemEndpoints,
} from './admin'
import type { ContentEndpoints } from './content'
import type { HomeEndpoints } from './home'
import type { LabelingEndpoints } from './labeling'
import type { ProblemSetEndpoints } from './problemset'
import type { AdminLessonEndpoints, TaskEndpoints } from './task'
import type { AccountEndpoints } from './account'
import type { AchievementEndpoints } from './achievement'
import type { AuthEndpoints } from './auth'
import type { AdminMascotEndpoints, MascotEndpoints } from './mascot'
import type { RankingEndpoints } from './ranking'
import type { SiteEndpoints } from './site'
import type { AiEndpoints } from './ai'
import type { ContestEndpoints } from './contest'
import type { CoursewareEndpoints } from './courseware'
import type { DataAnalysisEndpoints } from './data-analysis'
import type { ModelTrainingEndpoints } from './model-training'
import type { FlowchartEndpoints } from './flowchart'
import type { ProblemEndpoints } from './problem'
import type { SubmissionEndpoints } from './submission'

/**
 * 回的不是 JSON 信封（图片、文件下载、流）。后端 handler 自己 `new Response`，
 * 前端不走 `call`，用 `endpointUrl` 拼地址
 */
export interface RawResponse {
  readonly raw: true
}

export type Endpoints = LabelingEndpoints &
  ContentEndpoints &
  AdminTutorialEndpoints &
  AdminLearnEndpoints &
  ProblemSetEndpoints &
  AdminProblemSetEndpoints &
  TaskEndpoints &
  AdminLessonEndpoints &
  HomeEndpoints &
  AuthEndpoints &
  AccountEndpoints &
  AdminAccountEndpoints &
  SiteEndpoints &
  AdminConfEndpoints &
  AdminAnnouncementEndpoints &
  RankingEndpoints &
  AchievementEndpoints &
  AdminAchievementEndpoints &
  MascotEndpoints &
  AdminMascotEndpoints &
  AdminAnalyticsEndpoints &
  AdminTagEndpoints &
  ContestEndpoints &
  AdminContestEndpoints &
  AiEndpoints &
  AdminAiEndpoints &
  DataAnalysisEndpoints &
  ModelTrainingEndpoints &
  ProblemEndpoints &
  SubmissionEndpoints &
  FlowchartEndpoints &
  AdminProblemEndpoints &
  CoursewareEndpoints

export type EndpointKey = keyof Endpoints
export type EndpointMethod = 'GET' | 'POST' | 'PUT' | 'DELETE'

/** `'GET /labelings/:id'` → `'/labelings/:id'` */
export type EndpointPath<K extends string> = K extends `${EndpointMethod} ${infer P}` ? P : never

/** `'/labelings/:id/items/:itemId'` → `'id' | 'itemId'` */
export type PathParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never

export type EndpointResponse<K extends EndpointKey> = Endpoints[K]['response']
export type EndpointBody<K extends EndpointKey> = Endpoints[K] extends { body: infer B } ? B : never
export type EndpointQuery<K extends EndpointKey> = Endpoints[K] extends { query: infer Q } ? Q : never
