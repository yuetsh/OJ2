import { z } from 'zod'

import { sampleUserSchema } from './common'
import { achievementRaritySchema } from './achievement'
import { userProfileSchema, type UserProfile } from './auth'

/** 个性签名最多几个字。以前是 256，排名上要露出来后改成 30（九成签名本来就不超过 26 字） */
export const MOOD_MAX = 30

export const registerRequestSchema = z.object({
  username: z.string().trim().min(1).max(32),
  email: z.email().max(64),
  password: z.string().min(6).max(20),
})

/**
 * 学生自己能改的资料。**真名不在这里**：它只在后台改（PUT /admin/users/:id）。原来这里收 realName，
 * 界面上早就没入口了，但接口还认 —— 早几届有 44 人把真名改成了外号（「超级无敌暴龙战士」）
 */
export const updateProfileRequestSchema = z.object({
  avatar: z.string().max(256).optional(),
  /** 排名上要挂出来（`MOOD_MAX`），太长了榜上放不下 */
  mood: z.string().trim().max(MOOD_MAX, `个性签名最多 ${MOOD_MAX} 个字`).nullable().optional(),
})

export const rankProfileSchema = z.object({
  id: z.number().int(),
  user: sampleUserSchema,
  acceptedNumber: z.number().int(),
  submissionNumber: z.number().int(),
  mood: z.string().nullable(),
  /**
   * 在线与否。**null 表示「这个调用方不该知道」** —— 学生之间互相盯着谁在刷题
   * 不合适，所以只对老师及以上下发 true/false，其余一律 null。
   * 三态是有意的：写成 boolean 的话，学生看到的 false 和真的离线分不开。
   */
  isOnline: z.boolean().nullable().default(null),
})

/**
 * 周榜的一行。`solvedCount` 是**本周首次 AC 的题目数** —— 不是「本周 AC 过的去重题数」。
 * 后者会把上周就做出来的题重交一次也算成本周成绩，等于给刷榜留了个口子；
 * 而周榜的全部意义是「这一周你往前走了多少」，只有首次通过才算往前走。
 */
export const weeklyRankItemSchema = z.object({
  user: sampleUserSchema,
  solvedCount: z.number().int().positive(),
  submissionCount: z.number().int().nonnegative(),
  rank: z.number().int().positive(),
})

export const weeklyRankSchema = z.object({
  /** 本周一 0:00（东八区）对应的 UTC 时刻，前端拿它显示统计区间 */
  start: z.string(),
  scope: z.enum(['global', 'class']),
  /** `scope = "class"` 时是我的班号，全服榜为 null */
  className: z.string().nullable(),
  /** 本周有新增 AC 的总人数。榜面只回前几名，这个数是全量 */
  total: z.number().int().nonnegative(),
  results: z.array(weeklyRankItemSchema),
  /**
   * 我这周的位置。**本周一题没做出来就是 null**，和「没登录」「身份不入榜」同一个值 ——
   * 这三种情况前端都该显示「做出 1 题就能上榜」那句，不需要区分。
   */
  me: weeklyRankItemSchema.nullable(),
})

export const problemRankSchema = z.object({
  className: z.string(),
  rank: z.number().int(),
  classAcCount: z.number().int().nonnegative(),
  allAcCount: z.number().int().nonnegative(),
})

export const publicProfileSchema = userProfileSchema

export type RegisterRequest = z.input<typeof registerRequestSchema>
export type UpdateProfileRequest = z.input<typeof updateProfileRequestSchema>
export type ProblemRank = z.infer<typeof problemRankSchema>
export type RankProfile = z.infer<typeof rankProfileSchema>
export type WeeklyRankItem = z.infer<typeof weeklyRankItemSchema>
export type WeeklyRank = z.infer<typeof weeklyRankSchema>

export type PublicProfile = z.infer<typeof publicProfileSchema>

/**
 * 知识点地图：每个知识点做对了几道、在第几档。只给自己看（`/me/knowledge`），不出排名。
 *
 * 档位 0–4：0 没碰过、1 入门（做对 1 道）、2 会了（3 道）、3 熟练、4 精通，后两档的
 * 门槛按这个知识点的题量缩放（见 routes/account.ts 的 levelThresholds）。「入门」那一档
 * 是为「只做对一两道」的学生加的：2025 秋一学期一档都没升的 151 人里，71 人做对过带
 * 标签的题，只是没到 3 道，只看结果的档位设计下他们什么都看不到。
 */
export const knowledgeLevelSchema = z.object({
  name: z.string(),
  /** 这个知识点下公开的题库题数（不含比赛题） */
  problemCount: z.number().int(),
  solved: z.number().int(),
  level: z.number().int(),
  /** 本周一 0 点时的档位，和 level 不同就是「本周升级了」 */
  levelAtWeekStart: z.number().int(),
  /** 升到下一档要累计做对几道（总数，不是差值）；已经是最高档为 null */
  nextAt: z.number().int().nullable(),
})

export const knowledgeMapSchema = z.object({
  /** 题数 ≥ 10 的知识点，按题数从多到少 */
  tags: z.array(knowledgeLevelSchema),
  /**
   * 同班 30% 以上的同学点亮过的知识点。「还没碰过」只从这里挑 —— 不然学 Python 的班
   * 会看到「C 语言：还没碰过」。没有班级时为空。
   */
  classTouched: z.array(z.string()),
})

export type KnowledgeLevel = z.infer<typeof knowledgeLevelSchema>
export type KnowledgeMap = z.infer<typeof knowledgeMapSchema>

/**
 * 个人主页（`/profiles/:username/overview`，设计稿「我的主页与设置」定稿）。
 *
 * 看自己、同学看、老师看是同一份接口，差别在后端按看的人裁：`unsolved` 和 `knowledge`
 * 只给本人和老师（知识点不开放给同学 —— 开放了就成了另一张排行榜），同学拿到的是 null。
 */
export const profileSolvedSchema = z.object({
  displayId: z.string(),
  title: z.string(),
  /** 第一次做对的时刻，按它分天 */
  solvedAt: z.string(),
  /** 知识点标签（category = knowledge），「按知识点」看时按它分组 */
  tags: z.array(z.string()),
})

export const profileUnsolvedSchema = z.object({
  displayId: z.string(),
  title: z.string(),
  attempts: z.number().int(),
})

export const profileAchievementSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  description: z.string(),
  icon: z.string(),
  rarity: achievementRaritySchema,
  unlockTime: z.string(),
})

export const profileOverviewSchema = z.object({
  /** 四个时间（用户 2026-10-12 要求保留）。一次没交过时前两个为 null、activeDays 为 0 */
  firstSubmissionAt: z.string().nullable(),
  latestSubmissionAt: z.string().nullable(),
  /** 有提交的日历天数（东八区），比赛提交也算 */
  activeDays: z.number().int(),
  now: z.string(),
  /** 这学期在本班第几（和排名页同口径）。没班级、一道没做对、不计入排名、不是学生时为 null */
  classRank: z.object({ rank: z.number().int(), total: z.number().int() }).nullable(),
  /** 被老师设成不计入排名。只告诉本人和老师，同学看到的恒为 false */
  rankHidden: z.boolean(),
  /** 做对的题，新的在前；比赛里的提交不算 */
  solved: z.array(profileSolvedSchema),
  /** 交过还没做对的题，最近交的在前；同学看时为 null */
  unsolved: z.array(profileUnsolvedSchema).nullable(),
  knowledge: knowledgeMapSchema.nullable(),
  /**
   * 同学看他时的「你和他」：你做对几道、其中几道他也做对了、你在本班第几（同班才有）。
   * 本人、老师看时为 null
   */
  versus: z
    .object({
      solved: z.number().int(),
      both: z.number().int(),
      classRank: z.object({ rank: z.number().int(), total: z.number().int() }).nullable(),
    })
    .nullable(),
  achievements: z.object({
    total: z.number().int(),
    /** 解锁了的，新的在前 */
    unlocked: z.array(profileAchievementSchema),
  }),
})

export type ProfileSolved = z.infer<typeof profileSolvedSchema>
export type ProfileUnsolved = z.infer<typeof profileUnsolvedSchema>
export type ProfileAchievement = z.infer<typeof profileAchievementSchema>
export type ProfileOverview = z.infer<typeof profileOverviewSchema>

export interface AccountEndpoints {
  /** 注册，201 */
  'POST /users': { body: RegisterRequest; response: { ok: true } }
  /** 没登录回 null：不让匿名经排名枚举用户名再批量拿资料 */
  'GET /profiles/:username': { response: UserProfile | null }
  'GET /profiles/:username/overview': { response: ProfileOverview }
  'PUT /me/profile': { body: UpdateProfileRequest; response: UserProfile }
  /** multipart，字段名 image */
  'POST /me/avatar': { body: FormData; response: { avatar: string } }
  /** 退回默认头像 */
  'DELETE /me/avatar': { response: { avatar: string } }
  /** 认不出的 scope 一律当 global */
  'GET /rankings/weekly': { query: { scope?: 'global' | 'class' }; response: WeeklyRank }
  'GET /me/knowledge': { response: KnowledgeMap }
  'GET /problems/:displayId/rank': { response: ProblemRank }
  /** 目前没有前端在调 */
  'POST /me/problem-display-ids/refresh': { response: null }
}
