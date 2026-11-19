import { z } from 'zod'
import { TIME_ZONE_OFFSET_MINUTES } from './time'

/**
 * 看板娘的互动记录（POST /mascot/events）。前台每次互动发一条，落进 `mascot_event`：
 *
 * - `open`：点她冒出气泡（situation = 她当时判断的情况，line = 说的那句）
 * - `action`：点了气泡里的按钮（action = 按钮上的字）
 * - `speak`：她主动开口（situation / line 同 open）
 * - `pat`：连点触发了摸头彩蛋
 * - `overclick`：连点到她嫌烦
 * - `move`：被拖到了别处（line 记落点贴的边，比如 `right bottom`）
 * - `play`：被摆弄（action 记 `fling` 甩出去 / `shake` 拎着摇晕 / `tickle` 鼠标蹭着挠痒，line 是她说的那句）
 * - `answer`：回答了她闲聊时问的问题（situation = `ask.<题>`，action = 选的那一项的键，line 是她接的那句）
 * - `pose`：第一次见到她的某个样子（action = 姿势名，见前台 shared/mascot/poses.ts 的 MASCOT_POSES）。
 *   见过的不再记，所以一人一个姿势至多一条，主页「见过她的样子」按它数
 * - `dress`：拿小鱼干给她换了一身衣服（action = 衣服，见 MASCOT_OUTFIT_COSTS；`none` 是换回平时那身，不花鱼）。
 *   当天（东八区）最后一次换的那身就是她今天穿的
 * - `daily`：她今天给这个学生挑的题（action = 题目 id）。**只有后端写**（第一次拉 profile 时挑好记下），
 *   前台发来的不收；当天做对这道多给 MASCOT_DAILY_BONUS 条小鱼干，按它算
 * - `feed`：喂了她一条小鱼干（line 是她说的那句）。小鱼干做对新题攒，喂一条记一条，剩几条按这个算（见 mascotProfileSchema.fish）
 *
 * 另外两种不是对她做的，是她要看的行为，别处没有存：
 * - `trial`：在题目页运行了例子 / 自己输入（action 记 `samples` / `custom`）
 * - `help`：在题目页举了手
 *
 * `open` / `speak` / `pat` / `overclick` / `play` / `feed` 的 line 合起来就是她对这个学生说过的话（GET /mascot/journal，主页的台词收集）。
 *
 * 不记代码、不记按键。
 */
export const MASCOT_EVENT_KINDS = [
  'open',
  'action',
  'speak',
  'pat',
  'overclick',
  'move',
  'play',
  'answer',
  'feed',
  'pose',
  'dress',
  'daily',
  'trial',
  'help',
] as const
/** 这几种的 line 是她说出口的话，算进台词收集 */
export const MASCOT_SPOKEN_KINDS = ['open', 'speak', 'pat', 'overclick', 'play', 'feed'] as const satisfies readonly (typeof MASCOT_EVENT_KINDS)[number][]
export const mascotEventKindSchema = z.enum(MASCOT_EVENT_KINDS)
export type MascotEventKind = z.infer<typeof mascotEventKindSchema>

export const mascotEventSchema = z.object({
  kind: mascotEventKindSchema,
  situation: z.string().max(64).optional(),
  line: z.string().max(100).optional(),
  action: z.string().max(32).optional(),
  /** 当时在哪一页（路由路径，不带查询串） */
  path: z.string().max(200),
})
export type MascotEventInput = z.infer<typeof mascotEventSchema>

/** 小鱼干上线时每人先送几条：没做新题也能先喂着试试 */
export const MASCOT_FISH_GIFT = 3
/** 拿小鱼干能给她换的衣服（就是姿势名，图在前台 assets/mascot/），换一身要几条；穿到当天结束 */
export const MASCOT_OUTFIT_COSTS = {
  // 节日装、睡衣：5 条（最早上线的，价格别改，已经买过的人是按这个扣的）
  'festival-spring': 5,
  'festival-mid-autumn': 5,
  'festival-christmas': 5,
  'festival-halloween': 5,
  'festival-valentine': 5,
  pajama: 5,
  // 日常装：3 条。图就是她闲着时摆的那几张（poses.ts 的 DAILY、季节）
  cold: 3,
  umbrella: 3,
  music: 3,
  gaming: 3,
  painting: 3,
  picnic: 3,
} as const
export type MascotOutfit = keyof typeof MASCOT_OUTFIT_COSTS
export const MASCOT_OUTFITS = Object.keys(MASCOT_OUTFIT_COSTS) as MascotOutfit[]

/**
 * 图鉴奖励：见过的样子、听过的话（按说出口的不同的句子数）到了每一档，各送几条小鱼干。
 * 样子一共 91 个、台词 600 多句，最后一档留了余量。数由后端按记录算（fish.collect），学生改不了
 */
export const MASCOT_COLLECT_REWARDS = {
  poses: [
    [10, 1],
    [25, 2],
    [50, 3],
    [70, 4],
    [85, 5],
  ],
  lines: [
    [50, 1],
    [150, 2],
    [300, 3],
    [450, 5],
  ],
} as const
/** 她每天挑的那道题，当天做对多给几条小鱼干（做对新题本来的那一条照给） */
export const MASCOT_DAILY_BONUS = 2
/** dress 事件的 action 写这个是换回平时那身 */
export const MASCOT_OUTFIT_NONE = 'none'
/** 从这一天（东八区）起第一次做对的题才攒小鱼干，以前做对的不算 */
export const MASCOT_FISH_SINCE = '2026-11-09'

/**
 * 看板娘按人的行为挑话用的（GET /mascot/profile）。只给本人的（学生、老师都拉），进页面时拉一次。
 *
 * `recent` 是最近 20 次题库提交（不含比赛）里各类错误的次数；`runtimeErrorType` 是其中
 * 运行出错最多的那一种（NameError、TypeError …，C/C++ 没有这一项），没有就是 null。
 */
export const mascotProfileSchema = z.object({
  /** 一共点开过她几次（open 事件数），按账号算 */
  pokes: z.number().int(),
  /**
   * 一共做对了几道不同的题，含比赛题（就是成就的 accepted_count，user_stat 里存着的那个数）。
   * 看板娘的好感按它分档，点她多少次不算
   */
  solved: z.number().int(),
  /** 今天（东八区）做对了几道不同的题 */
  todaySolved: z.number().int(),
  /** 一共点过几次「太难了」（做对后的点评） */
  tooHard: z.number().int(),
  /** 这一周（东八区周一零点起）：题库里交了几次、跑了几次例子、举了几次手、要了几次 AI 提示 */
  week: z.object({
    submits: z.number().int(),
    trials: z.number().int(),
    helps: z.number().int(),
    aiHints: z.number().int(),
  }),
  /**
   * 跨天记得的事。「几天前」是东八区日历日之差，只看 7 天内、今天以前的；
   * 那件事之后已经说过对应那句（situation = memory.grudge / memory.pat）就是 null，同一件事只翻一次旧账
   */
  memory: z.object({
    /** 最近一次被点到背过身（situation = sulk 的那次点开）是几天前 */
    grudgeDaysAgo: z.number().int().nullable(),
    /** 最近一次被摸头是几天前 */
    patDaysAgo: z.number().int().nullable(),
    /** 今天以前做对了几道（和 solved 同一个口径）：和 solved 一比就知道今天升没升好感档 */
    solvedBeforeToday: z.number().int(),
    /** 今天说过「熟了一点」（memory.closer）没有 */
    closerSaidToday: z.boolean(),
    /** 连着第几天来找她（今天算一天；昨天没来就是 1） */
    streakDays: z.number().int(),
    /** 今天说过「连续第 N 天」（memory.streak）没有 */
    streakSaidToday: z.boolean(),
  }),
  /**
   * 小鱼干：上线时每人先送 MASCOT_FISH_GIFT 条，之后每做对一道**新**题（第一次做对的时刻在 MASCOT_FISH_SINCE 之后，
   * 含比赛题）攒一条，她每天挑的题当天做对再加 MASCOT_DAILY_BONUS 条（都算在 earned 里）；喂一条用一条（fed），换一身衣服用 MASCOT_OUTFIT_COSTS 里那身的条数（spent）；图鉴到档另有奖励，也算在 earned 里。
   * 剩几条 = 送的 + earned - fed - spent，前台算
   */
  fish: z.object({
    earned: z.number().int(),
    fed: z.number().int(),
    spent: z.number().int(),
    /** earned 里图鉴奖励（MASCOT_COLLECT_REWARDS）占的条数：涨了说明刚集到新的一档 */
    collect: z.number().int(),
  }),
  /** 她今天给挑的题（题号是给学生看的那个）和今天做对没有；挑不出（都做完了）是 null */
  daily: z.object({ problemId: z.string(), done: z.boolean() }).nullable(),
  /** 她今天穿的衣服（MASCOT_OUTFITS 之一），没换、换回来了是 null */
  outfit: z.string().nullable(),
  /** 见过她哪些样子（姿势名）：前台换上没见过的图才记一条 pose */
  poses: z.array(z.string()),
  /** 闲聊时问过的问题，每题最后一次选的是哪一项（`ask.<题>` 去掉前缀 → 选项的键） */
  answers: z.record(z.string(), z.string()),
  recent: z.object({
    total: z.number().int(),
    wrongAnswer: z.number().int(),
    compileError: z.number().int(),
    runtimeError: z.number().int(),
    timeout: z.number().int(),
    runtimeErrorType: z.string().nullable(),
  }),
})
export type MascotProfile = z.infer<typeof mascotProfileSchema>

/**
 * 她指出过的代码错误：哪种（situation：`lint.typo`、`problem.chinesePunct` ……，名字由前台对）、几次。
 * 是她说出口的次数（主动说的 speak 和点她时说的 open），不是代码里出现的次数
 */
export const mascotMistakesSchema = z.array(z.object({ situation: z.string(), count: z.number().int() }))
export type MascotMistakes = z.infer<typeof mascotMistakesSchema>

/**
 * 和她的相处记录（GET /mascot/journal），主页「小鲸鱼」那张卡和点开的那一页用。只给本人看。
 *
 * `lines` 是她对这个学生说过的话（上面 MASCOT_SPOKEN_KINDS 的 line），去重，最近说的在前。
 * 记下来的是填好数的那一句（「还差 3 道」），前台和台词表对的时候把 `{n}` 当通配。
 */
export const mascotJournalSchema = z.object({
  /** 第一次碰她的时刻，从没碰过是 null */
  firstAt: z.string().nullable(),
  /** 有几天（东八区日历日）碰过她 */
  days: z.number().int(),
  /** 各种互动的次数 */
  counts: z.object({
    /** 点开她说话 */
    opens: z.number().int(),
    /** 点了气泡里的按钮 */
    actions: z.number().int(),
    /** 摸头 */
    pats: z.number().int(),
    /** 惹到她背过身去 */
    sulks: z.number().int(),
    /** 拖着她挪地方 */
    moves: z.number().int(),
    /** 藏到屏幕边上 */
    peeks: z.number().int(),
    /** 甩出去 */
    flings: z.number().int(),
    /** 拎着摇晕 */
    shakes: z.number().int(),
    /** 喂小鱼干 */
    feeds: z.number().int(),
    /** 给她换衣服 */
    dresses: z.number().int(),
    /** 挠痒 */
    tickles: z.number().int(),
    /** 她主动跟你说话 */
    spoken: z.number().int(),
  }),
  /** 一天里各个钟点（东八区 0～23 点）碰她的次数，24 个 */
  byHour: z.array(z.number().int()),
  /** 最常在哪一页碰她（路由路径的第一段，比如 `problem`），没有就是 null */
  favoritePage: z.string().nullable(),
  lines: z.array(z.string()),
  /** 见过她哪些样子（姿势名），同 mascotProfileSchema.poses */
  poses: z.array(z.string()),
  mistakes: mascotMistakesSchema,
  /**
   * 回忆：几件「第一次」和里程碑各发生在什么时候，按时间排。kind 是 first（第一次见面）、sulk（第一次惹到背过身）、
   * pat、feed、feed10（喂了第 10 条）、dress、fling、tickle、answer；没发生过的不在里面
   */
  moments: z.array(z.object({ kind: z.string(), at: z.string() })),
})
export type MascotJournal = z.infer<typeof mascotJournalSchema>

/**
 * 去同学主页串门时看到的（GET /mascot/of/:username）：对方的小鲸鱼今天穿着什么、认识多久、见过几个样子。
 * 只有这几样，互动次数、听过的话是对方自己的事，不给别人看。对方从没碰过她，firstAt 是 null
 */
export const mascotVisitSchema = z.object({
  firstAt: z.string().nullable(),
  /** 今天穿的衣服（MASCOT_OUTFITS 之一），没换是 null */
  outfit: z.string().nullable(),
  /** 见过她几个样子 */
  poses: z.number().int(),
  /** 她给这个学生指出过的错。只给老师（看的人是老师才有），同学之间不给，是 null */
  mistakes: mascotMistakesSchema.nullable(),
})
export type MascotVisit = z.infer<typeof mascotVisitSchema>

/**
 * 农历节日的公历日期（春节是正月初一，中秋是八月十五），只能查表。用完了往后补几年，
 * 没补上的年份就是不换装、拿不到「过节啦」，不会出错
 */
const SPRING_FESTIVAL: Record<number, string> = { 2027: '02-06', 2028: '01-26', 2029: '02-13', 2030: '02-03' }
const MID_AUTUMN: Record<number, string> = { 2026: '09-25', 2027: '09-15', 2028: '10-03', 2029: '09-22', 2030: '09-12' }
const DAY_MS = 86_400_000

/** 东八区的「月-日」和日序号（固定偏移，见 time.ts） */
function wallDay(ms: number) {
  const wall = new Date(ms + TIME_ZONE_OFFSET_MINUTES * 60_000)
  return { year: wall.getUTCFullYear(), md: wall.toISOString().slice(5, 10), day: Math.floor(wall.getTime() / DAY_MS) }
}

/** 离某个农历节日的当天差几天（在它前面是负数），这一年没查到就是 null */
function offsetFrom(table: Record<number, string>, ms: number) {
  const { year, day } = wallDay(ms)
  const md = table[year]
  if (!md) return null
  return day - Math.floor(Date.parse(`${year}-${md}T00:00:00Z`) / DAY_MS)
}

/**
 * 这一刻是哪个节日（她平时那张换成节日装、给她穿上那天的节日装算「过节啦」），不是节日是 null。
 * 春节是除夕到元宵（放寒假了，回来做题的才看得到），中秋是前一天和当天（放假前最后一天在学校），别的就是那一天
 */
export function mascotFestival(ms = Date.now()): MascotFestivalOutfit | null {
  const { md } = wallDay(ms)
  if (md === '02-14') return 'festival-valentine'
  if (md === '10-31') return 'festival-halloween'
  if (md === '12-24' || md === '12-25') return 'festival-christmas'
  const spring = offsetFrom(SPRING_FESTIVAL, ms)
  if (spring !== null && spring >= -1 && spring <= 14) return 'festival-spring'
  const midAutumn = offsetFrom(MID_AUTUMN, ms)
  if (midAutumn !== null && midAutumn >= -1 && midAutumn <= 0) return 'festival-mid-autumn'
  return null
}
export type MascotFestivalOutfit = Extract<MascotOutfit, `festival-${string}`>

/**
 * 后台「小鲸鱼」页把她主动说的话分成几类看有没有人理（situation 按前缀归类，见 routes/admin/mascot.ts）。
 * 指错（lint.*、中文标点）不在这里：学生改代码就是理了她，不会去点她，单独在 mistakes 里按人数看
 */
export const MASCOT_SPEECH_GROUPS = ['cheer', 'help', 'chat', 'ask', 'daily', 'collect'] as const
/** 后台「小鲸鱼」页「学生拿她干什么」那几行，顺序就是显示顺序 */
export const MASCOT_PLAY_KEYS = ['open', 'action', 'pat', 'pester', 'sulk', 'move', 'peek', 'fling', 'shake', 'tickle', 'feed', 'dress', 'answer'] as const

/**
 * 后台「小鲸鱼」（GET /admin/mascot/stats?start=）：学生拿她干什么、她说的话有没有人理、她指出过哪些错。
 * 只算学生（STUDENT_ROLES），老师自己点的不算。`start` 不给就是从有记录那天起。
 * 「碰过她」= 对她做过事（点开、按按钮、摸、拖、甩、喂、换衣服、回答），跑例子、举手不算
 */
export const adminMascotStatsSchema = z.object({
  /** 这段时间碰过她的学生 */
  touched: z.number().int(),
  /** 这段时间交过题的学生：「碰过她的占几成」拿它当分母 */
  active: z.number().int(),
  /** 每天（东八区）碰过她的学生、交过题的学生，没人的那天也有一行 */
  daily: z.array(z.object({ day: z.string(), touched: z.number().int(), active: z.number().int() })),
  /** 各种玩法的次数、人数，key 是 MASCOT_PLAY_KEYS 之一 */
  plays: z.array(z.object({ key: z.enum(MASCOT_PLAY_KEYS), count: z.number().int(), users: z.number().int() })),
  /** 她主动说的话（speak）：说了几次、对几个人说过、说完 1 分钟内学生理了她（点她、按按钮、摸、喂、回答）的次数 */
  speech: z.array(z.object({ group: z.enum(MASCOT_SPEECH_GROUPS), said: z.number().int(), users: z.number().int(), answered: z.number().int() })),
  /** 点开时她给的按钮，按了几次、几个人按过，多的在前，最多 12 个 */
  buttons: z.array(z.object({ label: z.string(), count: z.number().int(), users: z.number().int() })),
  /**
   * 她指出过的代码错误，一人一种一行（situation 同 mascotMistakesSchema，名字由前台对；
   * 几种 situation 说的是同一种错，前台合并时要按人去重，所以不在后端先数人数）
   */
  mistakes: z.array(z.object({ situation: z.string(), userId: z.number().int(), count: z.number().int() })),
  /** 换过的衣服（MASCOT_OUTFITS 之一）：换了几次、几个人换过 */
  outfits: z.array(z.object({ outfit: z.string(), count: z.number().int(), users: z.number().int() })),
  /** 按班：这段时间交过题的学生、碰过她的、点开几次、喂了几条。两样都是 0 的班不出 */
  classes: z.array(
    z.object({
      className: z.string().nullable(),
      active: z.number().int(),
      touched: z.number().int(),
      opens: z.number().int(),
      fed: z.number().int(),
    }),
  ),
  /** 跟她最熟的 10 个学生：这段时间有几天碰过她，次数都是这段时间的；见过的样子不分时间段 */
  regulars: z.array(
    z.object({
      username: z.string(),
      className: z.string().nullable(),
      days: z.number().int(),
      opens: z.number().int(),
      pats: z.number().int(),
      fed: z.number().int(),
      poses: z.number().int(),
    }),
  ),
})
export type AdminMascotStats = z.infer<typeof adminMascotStatsSchema>

export interface MascotEndpoints {
  /** 记一条互动。限流、换衣服鱼不够、前台发来的 daily 都是静默不记，照样回 null */
  'POST /mascot/events': { body: MascotEventInput; response: null }
  'GET /mascot/profile': { response: MascotProfile }
  'GET /mascot/journal': { response: MascotJournal }
  'GET /mascot/of/:username': { response: MascotVisit }
}

export interface AdminMascotEndpoints {
  /** start 是时间段的起点（ISO），不给就是从有记录那天起 */
  'GET /admin/mascot/stats': { query: { start?: string }; response: AdminMascotStats }
}
