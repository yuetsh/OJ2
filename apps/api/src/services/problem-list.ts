import { sql } from 'drizzle-orm'

import { schema } from '../db'

/**
 * 题目列表一行（`ProblemListItem`）要用的列：公开题库、相似题推荐、比赛题表三处共用。
 *
 * 别图省事写 `problem: schema.problem, user: schema.user`：题面、样例、模板、测试点分数
 * 平均每道 2.3KB，作者那一行还带着密码哈希，列表一列都用不上，却要跟着 join、排序、
 * 分组整个搬一遍。题库第一页那条查询快照实测 13ms → 4.5ms。
 *
 * 要在 join 了 `user` 和 `user_profile` 的查询里用（作者和真名）。
 */
export const problemListColumns = {
  problem: {
    id: schema.problem.id,
    displayId: schema.problem.displayId,
    title: schema.problem.title,
    submissionNumber: schema.problem.submissionNumber,
    acceptedNumber: schema.problem.acceptedNumber,
    difficulty: schema.problem.difficulty,
    contestId: schema.problem.contestId,
    allowFlowchart: schema.problem.allowFlowchart,
    showFlowchart: schema.problem.showFlowchart,
    hasAstRules: sql<boolean>`${schema.problem.astRules} is not null`,
    languages: schema.problem.languages,
    fixMaxLines: schema.problem.fixMaxLines,
  },
  user: { id: schema.user.id, username: schema.user.username },
  realName: schema.userProfile.realName,
}

type Problem = typeof schema.problem.$inferSelect

/** `problemListColumns` 查出来的一行。select 的结果配不上它会在传给 listItem 的地方编译报错 */
export interface ProblemListRow {
  problem: Pick<
    Problem,
    | 'id'
    | 'displayId'
    | 'title'
    | 'submissionNumber'
    | 'acceptedNumber'
    | 'difficulty'
    | 'contestId'
    | 'allowFlowchart'
    | 'showFlowchart'
    | 'languages'
    | 'fixMaxLines'
  > & { hasAstRules: boolean }
  user: { id: number; username: string }
  realName: string | null
}
