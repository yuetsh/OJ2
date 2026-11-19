/**
 * 后台「小鲸鱼」：学生拿看板娘干什么、她说的话有没有人理、她指出过哪些错（契约 adminMascotStatsSchema）。
 *
 * 全从 mascot_event 现数，只算学生（STUDENT_ROLES）。以前这些都是临时连库写 SQL 看的
 * （11-04、11-09 两次调她的说话频率、玩法都是按这么看出来的数定的），放到后台就不用每次再写。
 *
 * - 「碰过她」只算对她做的事，跑例子（trial）、举手（help）、第一次见到某张图（pose）、每天一道（daily，后端自己记的）不算。
 * - 「理了她」：她主动说完（speak）1 分钟内，同一个人点了她、按了按钮、摸、甩、喂、回答。
 *   指错不按这个看 —— 学生改代码就是理了，不会去点她 —— 单独按人数给。
 */

import { MASCOT_OUTFIT_NONE, MASCOT_PLAY_KEYS, MASCOT_SPEECH_GROUPS, STUDENT_ROLES, type AdminMascotStats } from '@oj2/contract'
import { sql } from 'drizzle-orm'
import { Hono } from 'hono'

import { requireTeacher, type AppEnv } from '../../auth/middleware'
import { db, schema } from '../../db'
import { success } from '../../http'
import { calendarDay, dayNumber, dayStart, dayText, localTime } from '../../time'

export const adminMascotRoutes = new Hono<AppEnv>()

const STUDENTS = sql.join(
  STUDENT_ROLES.map((role) => sql`${role}`),
  sql`, `,
)
const TOUCHED = sql.raw(`'open', 'action', 'pat', 'overclick', 'move', 'play', 'answer', 'feed', 'dress'`)
const ANSWERED = sql.raw(`'open', 'action', 'pat', 'overclick', 'play', 'answer', 'feed'`)
const MISTAKE = sql`(situation like 'lint.%' or situation like 'problem.chinesePunct%')`
/** 跨很久的「全部」也只画这么多天的柱子（她 2026-11-03 才上线，一学期也就一百多天） */
const MAX_DAYS = 200

/**
 * 她主动说的话归成几类（MASCOT_SPEECH_GROUPS）。situation 的名字见前台 shared/mascot/lines.ts：
 * 做对了夸她的、卡住了给主意的（题目页其余的、idle、habit、class 里不是夸的）、闲聊（含好感、旧账、老师版闲聊）、
 * 问问题、每天一道、图鉴奖励和成就。归不进去的算 help —— 新加的题目页台词多半是这一类
 */
const SPEECH_GROUP = sql.raw(`case
  when situation in ('problem.accepted', 'problem.acceptedFish', 'problem.firstTry', 'problem.finally', 'daily.solved', 'class.firstSolver', 'today.count') then 'cheer'
  when situation like 'chat.%' or situation like 'affinity.%' or situation like 'memory.%' or situation = 'teacher.chat' then 'chat'
  when situation like 'ask.%' then 'ask'
  when situation like 'daily.%' then 'daily'
  when situation like 'collect.%' or situation like 'unlock.%' then 'collect'
  else 'help'
end`)

/** 「学生拿她干什么」每一行怎么从事件里认（键见 MASCOT_PLAY_KEYS） */
const PLAY_FILTERS: Record<(typeof MASCOT_PLAY_KEYS)[number], string> = {
  open: `kind = 'open'`,
  action: `kind = 'action'`,
  pat: `kind = 'pat'`,
  pester: `kind = 'overclick'`,
  sulk: `kind = 'open' and situation = 'sulk'`,
  move: `kind = 'move' and coalesce(line, '') not like 'peek %'`,
  peek: `kind = 'move' and line like 'peek %'`,
  fling: `kind = 'play' and action = 'fling'`,
  shake: `kind = 'play' and action = 'shake'`,
  tickle: `kind = 'play' and action = 'tickle'`,
  feed: `kind = 'feed'`,
  dress: `kind = 'dress' and action <> '${MASCOT_OUTFIT_NONE}'`,
  answer: `kind = 'answer'`,
}

function parseStart(value: string | undefined) {
  if (!value) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}

adminMascotRoutes.get('/mascot/stats', requireTeacher, async (c) => {
  const e = schema.mascotEvent
  // 最早从有记录那天零点算起（她 11-03 才上线）：不然「全部」「最近 30 天」交过题的学生会把她上线前的人都算进来，
  // 柱状图前面也是一排空的
  const asked = parseStart(c.req.query('start'))
  const [first] = await db.execute<{ at: string | null }>(sql`select min(${e.createdAt}) as at from ${e}`)
  const since = first?.at ? dayStart(first.at) : dayStart()
  const start = asked && Date.parse(asked) > Date.parse(since) ? asked : since

  /** 这段时间里学生的看板娘事件 */
  const ev = sql`
    select e.*, u.class_name
    from ${e} e join ${schema.user} u on u.id = e.user_id
    where e.created_at >= ${start} and u.admin_type in (${STUDENTS})
  `
  /** 这段时间里交过题的学生（含比赛题：考试时也能拖她摸她） */
  const active = sql`
    select s.user_id, s.create_time, u.class_name
    from ${schema.submission} s join ${schema.user} u on u.id = s.user_id
    where s.create_time >= ${start} and u.admin_type in (${STUDENTS})
  `
  /** 东八区的日历日（time.ts 的 localTime），列名是子查询里的 */
  const day = (column: string) => sql`to_char(${localTime(sql.raw(column))}, 'YYYY-MM-DD')`

  const [totals, eventDays, activeDays, plays, speech, buttons, mistakes, outfits, classes, regulars] = await Promise.all([
    db.execute<{ touched: number; active: number }>(sql`
      select
        (select count(distinct user_id)::int from (${ev}) t where kind in (${TOUCHED})) as touched,
        (select count(distinct user_id)::int from (${active}) a) as active
    `),
    db.execute<{ day: string; users: number }>(sql`
      select ${day('created_at')} as day, count(distinct user_id)::int as users
      from (${ev}) t where kind in (${TOUCHED}) group by 1
    `),
    db.execute<{ day: string; users: number }>(sql`
      select ${day('create_time')} as day, count(distinct user_id)::int as users from (${active}) a group by 1
    `),
    db.execute<Record<string, number>>(sql`
      select ${sql.join(
        MASCOT_PLAY_KEYS.map((key) =>
          sql.raw(
            `count(*) filter (where ${PLAY_FILTERS[key]})::int as "${key}", count(distinct user_id) filter (where ${PLAY_FILTERS[key]})::int as "${key}_users"`,
          ),
        ),
        sql`, `,
      )}
      from (${ev}) t
    `),
    db.execute<{ group: (typeof MASCOT_SPEECH_GROUPS)[number]; said: number; users: number; answered: number }>(sql`
      with t as (${ev})
      select ${SPEECH_GROUP} as "group", count(*)::int as said, count(distinct sp.user_id)::int as users,
        (count(*) filter (where exists (
          select 1 from ${e} r
          where r.user_id = sp.user_id and r.kind in (${ANSWERED})
            and r.created_at > sp.created_at and r.created_at <= sp.created_at + interval '60 seconds'
        )))::int as answered
      from t sp
      where sp.kind = 'speak' and not ${MISTAKE}
      group by 1
    `),
    db.execute<{ label: string; count: number; users: number }>(sql`
      select action as label, count(*)::int as count, count(distinct user_id)::int as users
      from (${ev}) t where kind = 'action' and action is not null
      group by 1 order by 2 desc, 1 limit 12
    `),
    db.execute<{ situation: string; user_id: number; count: number }>(sql`
      select situation, user_id, count(*)::int as count
      from (${ev}) t where kind in ('speak', 'open') and ${MISTAKE}
      group by 1, 2
    `),
    db.execute<{ outfit: string; count: number; users: number }>(sql`
      select action as outfit, count(*)::int as count, count(distinct user_id)::int as users
      from (${ev}) t where kind = 'dress' and action <> ${MASCOT_OUTFIT_NONE}
      group by 1 order by 2 desc
    `),
    db.execute<{ class_name: string | null; active: number; touched: number; opens: number; fed: number }>(sql`
      -- 没填班级的学生（class_name 是 null）也要一行，full join 拿 is not distinct from 连不上，所以拼起来再按班分组
      with t as (${ev}), a as (${active}),
      rows as (
        select class_name, user_id, kind, null::int as active_user from t
        union all
        select class_name, null, null, user_id from (select distinct class_name, user_id from a) d
      )
      select class_name,
        count(distinct active_user)::int as active,
        count(distinct user_id) filter (where kind in (${TOUCHED}))::int as touched,
        (count(*) filter (where kind = 'open'))::int as opens,
        (count(*) filter (where kind = 'feed'))::int as fed
      from rows
      group by 1
      having count(distinct active_user) > 0 or count(*) filter (where kind in (${TOUCHED})) > 0
      order by 2 desc, 3 desc
    `),
    db.execute<{ username: string; class_name: string | null; days: number; opens: number; pats: number; fed: number; poses: number }>(sql`
      with t as (${ev})
      select u.username, u.class_name, x.days, x.opens, x.pats, x.fed,
        (select count(distinct p.action)::int from ${e} p where p.user_id = x.user_id and p.kind = 'pose') as poses
      from (
        select user_id,
          count(distinct ${day('created_at')})::int as days,
          (count(*) filter (where kind = 'open'))::int as opens,
          (count(*) filter (where kind = 'pat'))::int as pats,
          (count(*) filter (where kind = 'feed'))::int as fed,
          count(*) as total
        from t where kind in (${TOUCHED})
        group by 1
      ) x join ${schema.user} u on u.id = x.user_id
      order by x.days desc, x.total desc
      limit 10
    `),
  ])

  const touchedByDay = new Map(eventDays.map((row) => [row.day, row.users]))
  const activeByDay = new Map(activeDays.map((row) => [row.day, row.users]))
  const lastDay = dayNumber(calendarDay())
  const firstDay = Math.max(dayNumber(calendarDay(start)), lastDay - MAX_DAYS + 1)
  const daily = Array.from({ length: lastDay - firstDay + 1 }, (_, i) => {
    const d = dayText(firstDay + i)
    return { day: d, touched: touchedByDay.get(d) ?? 0, active: activeByDay.get(d) ?? 0 }
  })
  const playRow = plays[0] ?? {}
  const speechByGroup = new Map(speech.map((row) => [row.group, row]))

  return success(c, {
    touched: totals[0]?.touched ?? 0,
    active: totals[0]?.active ?? 0,
    daily,
    plays: MASCOT_PLAY_KEYS.map((key) => ({ key, count: playRow[key] ?? 0, users: playRow[`${key}_users`] ?? 0 })),
    speech: MASCOT_SPEECH_GROUPS.map((group) => {
      const row = speechByGroup.get(group)
      return { group, said: row?.said ?? 0, users: row?.users ?? 0, answered: row?.answered ?? 0 }
    }),
    buttons: buttons.map((row) => ({ label: row.label, count: row.count, users: row.users })),
    mistakes: mistakes.map((row) => ({ situation: row.situation, userId: row.user_id, count: row.count })),
    outfits: outfits.map((row) => ({ outfit: row.outfit, count: row.count, users: row.users })),
    classes: classes.map((row) => ({ className: row.class_name, active: row.active, touched: row.touched, opens: row.opens, fed: row.fed })),
    regulars: regulars.map((row) => ({
      username: row.username,
      className: row.class_name,
      days: row.days,
      opens: row.opens,
      pats: row.pats,
      fed: row.fed,
      poses: row.poses,
    })),
  } satisfies AdminMascotStats)
})
