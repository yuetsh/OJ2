import {
  toAdminType,
  toProblemPermission,
  type AdminDataAnalysis,
  type AdminDataAnalysisListItem,
  type AdminLessonRequest,
  type CreateDataAnalysisRequest,
  type ReorderDataAnalysesRequest,
  type DataAnalysisAsset,
  type DataAnalysisAssetPreview,
  type DataAnalysisRunResult,
  type DataAnalysisTrialRequest,
  type SaveDataAnalysisRequest,
} from '@oj2/contract'
import type {
  AddContestProblemRequest,
  ChallengeInput,
  ChallengeSuggestionsResponse,
  CreateAchievementRequest,
  CreateContestRequest,
  CreateProblemRequest,
  GenerateSqlTestCaseRequest,
  ImportUsersRequest,
  MakeProblemPublicRequest,
  ReorderContestProblemsRequest,
  SqlPreviewRequest,
  UpdateAchievementRequest,
  UpdateAcmHelperRequest,
  UpdateContestRequest,
  UpdateProblemRequest,
} from '@oj2/contract'
import api, { call } from 'utils/api'
import { toAdminProblemRow } from 'admin/transforms'
import type {
  GenerateSqlTestCaseResponse,
  SqlTestCaseScript,
  AdminAiReport,
  AdminAiReportList,
  AdminContestList,
  OrphanImage,
  AdminProblem,
  AdminProblemList,
  AnnouncementEdit,
  BlankContest,
  BlankProblem,
  AdminContest,
  Exercise,
  ExerciseType,
  SqlDisplay,
  UploadTestCaseResponse,
  AdminUserForm,
  WebsiteConfig,
  AdminProblemSetBadge,
  TutorialEdit,
  TagCategory,
} from 'utils/types'
import type { AstCheckRequest, AstCheckResponse, GenerateTestInputsRequest, GenerateTestInputsResponse, TestCaseFiles } from '@oj2/contract'

export function getBaseInfo() {
  return call('GET /admin/dashboard')
}

/** 后台首页「抽一个人」：从这个班（班号）随机拿 10 个显示用的名字 */
export function randomUser10(classroom: string) {
  return call('GET /admin/random-usernames', {
    query: { classroom },
  })
}

export async function getProblemList(
  offset = 0,
  limit = 10,
  keyword: string,
  author?: string,
  contestID?: string,
  tagId?: number,
  /** 题型：sql = SQL 题，code = 编程题；不传是全部（比赛题列表不认） */
  kind?: 'sql' | 'code' | '',
  /** 1 = 学生看得到的，0 = 藏着的；不传是全部（比赛题列表不认） */
  visible?: '1' | '0' | '',
) {
  const endpoint = contestID ? `admin/contests/${contestID}/problems` : 'admin/problems'
  const res = await api.get<AdminProblemList>(endpoint, {
    params: {
      offset,
      limit,
      keyword,
      author,
      tagId,
      kind: kind || undefined,
      visible: visible || undefined,
    },
  })
  return {
    results: res.results.map(toAdminProblemRow),
    total: res.total,
    counts: res.counts ?? null,
  }
}

/** 勾了几道，一次让学生看得到 / 藏起来 */
export function batchSetProblemVisible(problemIds: number[], visible: boolean) {
  return call('POST /admin/problems/batch-visible', {
    body: { problemIds, visible },
  })
}

// 比赛「从题库中选择」用：列所有可见的公开题，不只是自己创建的
export async function getLibraryProblemList(offset = 0, limit = 10, keyword: string) {
  const res = await api.get<AdminProblemList>('admin/problems', {
    params: { offset, limit, keyword, library: 1 },
  })
  return {
    results: res.results.map(toAdminProblemRow),
    total: res.total,
  }
}

export function deleteProblem(id: number) {
  return api.delete(`admin/problems/${id}`)
}

// 比赛题与公开题共用一条删除路由，比赛由后端从题目推导
export function deleteContestProblem(id: number) {
  return api.delete(`admin/problems/${id}`)
}

// 比赛题也走这条：后端是同一条 PUT admin/problems/:id，比赛由题目自己推导，
// 所以不像新建那样需要分两个函数
export function editProblem(problem: AdminProblem | BlankProblem) {
  return api.put<AdminProblem>(`admin/problems/${(problem as AdminProblem).id}`, toProblemBody(problem) satisfies Partial<UpdateProblemRequest>)
}

export function toggleProblemVisible(problemID: number) {
  return call('PUT /admin/problems/:id/visibility', { path: { id: problemID } })
}

export function generateFlowchartFromPythonCode(python: string) {
  return call('POST /admin/problems/flowchart', {
    body: { python },
  })
}

export function getProblem(id: string | number) {
  return api.get<AdminProblem>(`admin/problems/${id}`)
}

// 标签管理
export function getTagAdminList(keyword = '') {
  return call('GET /admin/problem-tags', { query: { keyword } })
}

export function renameTag(id: number, name: string) {
  return call('PUT /admin/problem-tags/:id', { path: { id }, body: { name } })
}

export function setTagCategory(id: number, category: TagCategory) {
  return call('PUT /admin/problem-tags/:id/category', {
    path: { id },
    body: { category },
  })
}

export function deleteTag(id: number) {
  return call('DELETE /admin/problem-tags/:id', { path: { id } })
}

export function batchTagProblems(problemIds: number[], tagNames: string[], action: 'add' | 'remove') {
  return call('POST /admin/problems/batch-tag', {
    body: { problemIds, tagNames, action },
  })
}

// 用户排名（后台版，无 100 名上限；公开榜单是 oj/api.ts 的 getRank）
export function getAdminUserRank(offset: number, limit: number, keyword: string) {
  return call('GET /admin/rankings/users', {
    query: { offset, limit, keyword },
  })
}

// 用户列表
export function getUserList(
  offset = 0,
  limit = 10,
  type = '',
  keyword: string,
  orderBy = '',
  /** 班级，NO_CLASS 是「没填班级」 */
  className = '',
) {
  return call('GET /admin/users', {
    query: {
      offset,
      limit,
      keyword,
      type,
      orderBy,
      className: className || undefined,
    },
  })
}

/** 批量建号之前查重：这些用户名哪些已经有了 */
/** 批量建号查重：这个班里已经有的同名账号，和每个名字会建成的用户名 */
export function checkUsernames(className: string, names: string[]) {
  return call('POST /admin/users/check', {
    body: { className, names },
  })
}

// 编辑用户
export function editUser(user: AdminUserForm) {
  return call('PUT /admin/users/:id', {
    path: { id: user.id },
    body: {
      username: user.username,
      // 库里 email 没有空的（2026-10 核过），响应类型是 nullable 只因为列可空
      email: user.email ?? '',
      adminType: toAdminType(user.adminType),
      problemPermission: toProblemPermission(user.problemPermission),
      realName: user.realName ?? null,
      className: user.className ?? null,
      isDisabled: user.isDisabled,
      password: user.password ?? '',
    },
  })
}

// 重置用户密码，返回新密码
export async function resetPassword(userID: number) {
  const res = await call('POST /admin/users/:id/reset-password', { path: { id: userID } })
  return res.password
}

// 导入用户
/** 批量建号。addedClasses：这批里的新班级，后端已经顺手加进了班级列表 */
export function importUsers(users: ImportUsersRequest['users']) {
  return call('POST /admin/users', { body: { users } })
}

// 批量删除用户
export function deleteUsers(userIDs: number[]) {
  return call('DELETE /admin/users', { body: { ids: userIDs } })
}

export function getContestList(offset = 0, limit = 10, keyword: string) {
  return api.get<AdminContestList>('admin/contests', {
    params: { offset, limit, keyword },
  })
}

// 上传图片
export async function uploadImage(file: File): Promise<string> {
  const form = new window.FormData()
  form.append('image', file)
  const res = await call('POST /admin/upload-image', { body: form })
  return res.success ? res.filePath : ''
}

// 上传测试用例；SQL 题的压缩包是 1.sql..N.sql（每个文件一个测试点的建表+数据脚本）
export function uploadTestcases(file: File, options: { sql?: boolean } = {}) {
  const form = new window.FormData()
  form.append('file', file)
  if (options.sql) {
    form.append('sql', '1')
  }
  return api.post<UploadTestCaseResponse>('admin/test-cases', form)
}

// SQL 题测试点预览：后端跑一遍初始化脚本+标准答案，返回数据表和期望结果展示数据
export function previewSQLTestcase(data: {
  initSql: string
  refSql: string
  mode: 'query' | 'modify'
  /** 是不是题面上展示的那组（第 1 组）：增删改题只有它必须改到行 */
  shown: boolean
}) {
  return api.post<SqlDisplay>('admin/sql-test-cases/preview', data satisfies SqlPreviewRequest)
}

// 回显已上传的 SQL 测试点脚本内容（按 1.sql, 2.sql... 排序）
export function getSQLTestcaseScripts(problemId: number) {
  return api.get<SqlTestCaseScript[]>(`admin/problems/${problemId}/sql-scripts`)
}

// AI 根据标准答案生成一个 SQL 测试点初始化脚本
export function generateSQLTestcase(data: { refSql: string; mode: 'query' | 'modify' }) {
  return api.post<GenerateSqlTestCaseResponse>('admin/sql-test-cases/generate', data satisfies GenerateSqlTestCaseRequest)
}

// 编程题出题页：读回已有测试点的原文（太大的只给数量和大小）
export function getTestCaseFiles(problemId: number) {
  return api.get<TestCaseFiles>(`admin/problems/${problemId}/test-case-files`)
}

// 拿标准答案自测语法要求
export function checkAstRules(data: AstCheckRequest) {
  return api.post<AstCheckResponse>('admin/ast-check', data satisfies AstCheckRequest)
}

// 出题页「挑战」的候选：拿这道题历史上做对的代码挖
export function getChallengeSuggestions(problemId: number, language: string) {
  return api.post<ChallengeSuggestionsResponse>(`admin/problems/${problemId}/challenge-suggestions`, {
    language,
  })
}

// AI 按题面和标准答案想几组测试输入（输出由标准答案跑）
export function generateTestInputs(data: GenerateTestInputsRequest) {
  return api.post<GenerateTestInputsResponse>('admin/test-inputs/generate', data satisfies GenerateTestInputsRequest)
}

/** 出站补默认值。字段名两边已经一致，不再做键名转换 */
function toProblemBody(problem: AdminProblem | BlankProblem) {
  const p = problem as Partial<Omit<AdminProblem, 'flowchartData' | 'challenges'>> & {
    flowchartData?: Record<string, unknown> | null
    challenges?: Record<string, ChallengeInput[]> | null
  }
  return {
    _id: p._id,
    title: p.title,
    description: p.description,
    inputDescription: p.inputDescription ?? '',
    outputDescription: p.outputDescription ?? '',
    samples: p.samples ?? [],
    testCaseId: p.testCaseId,
    testCaseScore: p.testCaseScore ?? [],
    timeLimit: p.timeLimit,
    memoryLimit: p.memoryLimit,
    languages: p.languages ?? [],
    template: p.template ?? {},
    visible: p.visible,
    difficulty: p.difficulty,
    tags: p.tags ?? [],
    hint: p.hint ?? null,
    source: p.source ?? null,
    prompt: p.prompt ?? null,
    answers: p.answers ?? [],
    allowFlowchart: p.allowFlowchart ?? false,
    showFlowchart: p.showFlowchart ?? false,
    mermaidCode: p.mermaidCode ?? null,
    flowchartData: p.flowchartData ?? null,
    flowchartHint: p.flowchartHint ?? null,
    astRules: p.astRules ?? null,
    challenges: p.challenges ?? null,
    sqlConfig: p.sqlConfig ?? null,
  }
}

export function createProblem(problem: BlankProblem) {
  return api.post<AdminProblem>('admin/problems', toProblemBody(problem) satisfies Partial<CreateProblemRequest>)
}

export function createContestProblem(problem: BlankProblem) {
  // contestId 由 detail.vue 在提交前写进 problem 对象
  return api.post<AdminProblem>(`admin/contests/${problem.contestId}/problems`, toProblemBody(problem) satisfies Partial<CreateProblemRequest>)
}

/** 组件里的比赛对象是 snake_case，出站转成新后端要的 camelCase */
function toContestBody(contest: AdminContest | BlankContest) {
  return {
    title: contest.title,
    description: contest.description,
    tag: contest.tag,
    startTime: contest.startTime,
    endTime: contest.endTime,
    password: contest.password || null,
    visible: contest.visible,
  }
}

export function createContest(contest: BlankContest) {
  return api.post<AdminContest>('admin/contests', toContestBody(contest) satisfies CreateContestRequest)
}

export function editContest(contest: AdminContest | BlankContest) {
  return api.put<AdminContest>(`admin/contests/${(contest as AdminContest).id}`, toContestBody(contest) satisfies UpdateContestRequest)
}

export function cloneContest(contestId: number) {
  return api.post<AdminContest>(`admin/contests/${contestId}/clone`)
}

export function getContest(id: string) {
  return api.get<AdminContest>(`admin/contests/${id}`)
}

export function addProblemForContest(contestID: string, problemID: number, displayID: string) {
  return api.post<AdminProblem>(`admin/contests/${contestID}/problems/from-public`, {
    problemId: problemID,
    displayId: displayID,
  } satisfies AddContestProblemRequest)
}

/** 比赛题按这个顺序重新编号 1、2、3…（要给全这场比赛的题） */
export function reorderContestProblems(contestID: string, problemIds: number[]) {
  return api.put(`admin/contests/${contestID}/problems/order`, {
    problemIds,
  } satisfies ReorderContestProblemsRequest)
}

export function getWebsite() {
  return call('GET /admin/website')
}

export function editWebsite(data: WebsiteConfig) {
  return call('POST /admin/website', { body: data })
}

export function listInvalidTestcases() {
  return call('GET /admin/orphan-test-cases')
}

export function pruneInvalidTestcases(id?: string) {
  return call('DELETE /admin/orphan-test-cases', { query: { id } })
}

export function listOrphanImages() {
  return call('GET /admin/orphan-images')
}

/** 不带参数是全删；带 folder 只删那个目录的，再带 name 只删一张 */
export function pruneOrphanImages(target?: Pick<OrphanImage, 'folder'> & { name?: string }) {
  return call('DELETE /admin/orphan-images', { query: target })
}

export function getJudgeServer() {
  return call('GET /admin/judge-servers')
}

export function deleteJudgeServer(hostname: string) {
  return call('DELETE /admin/judge-servers/:hostname', { path: { hostname } })
}

export function getAnnouncementList(offset = 0, limit = 10) {
  return call('GET /admin/announcements', {
    query: { offset, limit },
  })
}

export function getAnnouncement(id: number) {
  return call('GET /admin/announcements/:id', { path: { id } })
}

export function deleteAnnouncement(id: number) {
  return call('DELETE /admin/announcements/:id', { path: { id } })
}

export function editAnnouncement(announcement: AnnouncementEdit) {
  const { id, ...body } = announcement
  return call('PUT /admin/announcements/:id', { path: { id }, body })
}

export function createAnnouncement(announcement: AnnouncementEdit) {
  const { id: _id, ...body } = announcement
  return call('POST /admin/announcements', { body })
}

export function getTutorialList() {
  return call('GET /admin/tutorials')
}

export function getTutorial(id: number) {
  return call('GET /admin/tutorials/:id', { path: { id } })
}

/** 「示例代码」界面上去掉了，`code` 不带：后端照原样留着发布脚本写进去的那份 */
function toTutorialBody(data: TutorialEdit) {
  return {
    title: data.title,
    content: data.content,
    project: data.project,
    isPublic: data.isPublic,
    order: data.order,
    type: data.type,
  }
}

export function createTutorial(data: TutorialEdit) {
  return call('POST /admin/tutorials', { body: toTutorialBody(data) })
}

export function updateTutorial(data: TutorialEdit) {
  return call('PUT /admin/tutorials/:id', { path: { id: data.id }, body: toTutorialBody(data) })
}

export function setTutorialProblems(id: number, problemIds: number[]) {
  return call('PUT /admin/tutorials/:id/problems', { path: { id }, body: { problemIds } })
}

export function getTutorialProblemCandidates(keyword: string) {
  return call('GET /admin/tutorial-problem-candidates', { query: { keyword } })
}

export function reorderTutorials(ids: number[]) {
  return call('PUT /admin/tutorial-order', { body: { ids } })
}

export function renameTutorialProject(type: 'python' | 'c', from: string, to: string) {
  return call('PUT /admin/tutorial-projects', { body: { type, from, to } })
}

export function deleteTutorial(id: number) {
  return call('DELETE /admin/tutorials/:id', { path: { id } })
}

export function setTutorialVisibility(id: number, isPublic: boolean) {
  return call('PUT /admin/tutorials/:id/visibility', { path: { id }, body: { isPublic } })
}

/**
 * 不走 call：前端的 Exercise 按题型把 `data` 收窄成了判别联合（utils/types.ts），
 * 契约里是 Record<string, unknown>，接口表的返回类型给不了组件要的那个
 */
export function getAdminExercises(tutorialId: number) {
  return api.get<Exercise[]>(`admin/tutorials/${tutorialId}/exercises`)
}

export async function createExercise(data: { tutorialId: number; type: ExerciseType; data: Record<string, unknown>; order: number }) {
  return call('POST /admin/exercises', { body: data })
}

export async function updateExercise(data: { id: number; type: ExerciseType; data: Record<string, unknown>; order: number; resetAttempts: boolean }) {
  return call('PUT /admin/exercises/:id', {
    path: { id: data.id },
    body: { type: data.type, data: data.data, order: data.order, resetAttempts: data.resetAttempts },
  })
}

export function deleteExercise(id: number) {
  return call('DELETE /admin/exercises/:id', { path: { id } })
}

// 将竞赛题目转为公开题目
export function makeProblemPublic(id: number, displayId: string) {
  return api.post<AdminProblem>(`admin/problems/${id}/make-public`, {
    displayId,
  } satisfies MakeProblemPublicRequest)
}

// 比赛辅助检查
export function updateACMHelperChecked(contest_id: number, rank_id: number, problem_id: string, checked: boolean) {
  return api.put(`admin/contests/${contest_id}/acm-helper`, {
    rankId: rank_id,
    problemId: problem_id,
    checked,
  } satisfies UpdateAcmHelperRequest)
}

// 专题管理 API
export function getProblemSetList(offset = 0, limit = 10, keyword = '') {
  return call('GET /admin/problem-sets', { query: { offset, limit, keyword } })
}

export function getProblemSetDetail(id: number) {
  return call('GET /admin/problem-sets/:id', { path: { id } })
}

export interface ProblemSetBody {
  title: string
  description: string
  /** 布置到哪天（东八区当天结束的 ISO 时刻）；null = 不布置 */
  assignedUntil: string | null
  visible: boolean
}

export function createProblemSet(data: ProblemSetBody) {
  return call('POST /admin/problem-sets', { body: data })
}

export function editProblemSet(id: number, data: ProblemSetBody) {
  return call('PUT /admin/problem-sets/:id', { path: { id }, body: data })
}

export function deleteProblemSet(id: number) {
  return call('DELETE /admin/problem-sets/:id', { path: { id } })
}

export function toggleProblemSetVisible(id: number) {
  return call('PUT /admin/problem-sets/:id/visibility', { path: { id } })
}

// 专题题目管理 API
export function getProblemSetProblems(problemSetId: number) {
  return call('GET /admin/problem-sets/:id/problems', { path: { id: problemSetId } })
}

/** 一次加好几道（题号），按给的顺序接在最后；找不到的、已经在里面的分开报回来 */
export function addProblemsToSet(problemSetId: number, problemIds: string[]) {
  return call('POST /admin/problem-sets/:id/problems', { path: { id: problemSetId }, body: { problemIds } })
}

export function setProblemRequired(problemSetId: number, itemId: number, isRequired: boolean) {
  return call('PUT /admin/problem-sets/:id/problems/:itemId', { path: { id: problemSetId, itemId }, body: { isRequired } })
}

export function reorderProblemSetProblems(problemSetId: number, ids: number[]) {
  return call('PUT /admin/problem-sets/:id/problems/order', { path: { id: problemSetId }, body: { ids } })
}

export function removeProblemFromSet(problemSetId: number, itemId: number) {
  return call('DELETE /admin/problem-sets/:id/problems/:itemId', { path: { id: problemSetId, itemId } })
}

// 专题奖章管理 API
export function getProblemSetBadges(problemSetId: number) {
  return call('GET /admin/problem-sets/:id/badges', { path: { id: problemSetId } })
}

export interface BadgeBody {
  name: string
  description: string
  icon: string
  conditionType: AdminProblemSetBadge['conditionType']
  conditionValue: number
}

export function createProblemSetBadge(problemSetId: number, data: BadgeBody) {
  return call('POST /admin/problem-sets/:id/badges', { path: { id: problemSetId }, body: data })
}

export function editProblemSetBadge(problemSetId: number, badgeId: number, data: BadgeBody) {
  return call('PUT /admin/problem-sets/:id/badges/:badgeId', { path: { id: problemSetId, badgeId }, body: data })
}

export function deleteProblemSetBadge(problemSetId: number, badgeId: number) {
  return call('DELETE /admin/problem-sets/:id/badges/:badgeId', { path: { id: problemSetId, badgeId } })
}

// 卡点分析：start 是时间段的起点（ISO），不给就是全部时间
export function getStuckProblems(params: { className?: string; start?: string }) {
  return call('GET /admin/problem-analytics/stuck', { query: params })
}

export function getStuckProblemDetail(id: number, params: { className?: string; start?: string }) {
  return call('GET /admin/problem-analytics/stuck/:id', { path: { id }, query: params })
}

// 小鲸鱼：start 是时间段的起点（ISO），不给就是从有记录那天起
export function getMascotStats(params: { start?: string }) {
  return call('GET /admin/mascot/stats', { query: params })
}

export function getLearnBoard(params: { type: 'python' | 'c'; className?: string }) {
  return call('GET /admin/learn-analytics/board', { query: params })
}

export function getLearnExercises(params: { type: 'python' | 'c'; className?: string }) {
  return call('GET /admin/learn-analytics/exercises', { query: params })
}

export function getLearnExerciseAttempts(exerciseId: number, params: { className?: string }) {
  return call('GET /admin/learn-analytics/exercises/:id/attempts', { path: { id: exerciseId }, query: params })
}

export function getLearnStudent(userId: number, params: { type: 'python' | 'c' }) {
  return call('GET /admin/learn-analytics/students/:id', { path: { id: userId }, query: params })
}

export function getGradeTrend(params: { grade?: string; compare?: string }) {
  return call('GET /admin/problem-analytics/grades', { query: params })
}

// AI 学习分析报告
export function getAIReportList(offset = 0, limit = 10, username = '') {
  return api.get<AdminAiReportList>('admin/ai/reports', {
    params: { offset, limit, username: username || undefined },
  })
}

export function getAIReportDetail(id: number) {
  return api.get<AdminAiReport>(`admin/ai/reports/${id}`)
}

export function pinAIReport(id: number) {
  return api.post<{ isPinned: boolean }>(`admin/ai/reports/${id}/pin`)
}

export function getPinnedAIReports() {
  return api.get<AdminAiReportList>('admin/ai/reports', {
    params: { pinnedOnly: 'true' },
  })
}

// ==================== 成就 ====================

import type { AdminAchievement, AchievementMetric as MetricOption } from '@oj2/contract'
export type { AdminAchievement, MetricOption }

/** 表单里可能带着 AdminAchievement 的其它字段（编辑时整个铺进来的），只挑请求体要的 */
function toAchievementBody(data: CreateAchievementRequest): CreateAchievementRequest {
  return {
    name: data.name,
    description: data.description,
    icon: data.icon,
    rarity: data.rarity,
    hidden: data.hidden ?? false,
    metric: data.metric,
    operator: data.operator,
    threshold: data.threshold,
    visible: data.visible ?? true,
    order: data.order ?? 0,
  }
}

export function getAdminAchievements() {
  return call('GET /admin/achievements')
}

export function getMetricOptions() {
  return call('GET /admin/achievement-metrics')
}

export function createAchievement(data: CreateAchievementRequest) {
  return call('POST /admin/achievements', { body: toAchievementBody(data) })
}

export function updateAchievement(data: UpdateAchievementRequest & { id: number }) {
  return call('PUT /admin/achievements/:id', { path: { id: data.id }, body: toAchievementBody(data) })
}

export function deleteAchievement(id: number) {
  return call('DELETE /admin/achievements/:id', { path: { id } })
}

// ---------- 课堂任务（class_lesson） ----------

export function getAdminLessons(offset: number, limit: number, filters: { className: string; teacher: number | null; mode: string }) {
  return call('GET /admin/lessons', {
    query: { offset, limit, className: filters.className, teacher: filters.teacher, mode: filters.mode },
  })
}

export function createAdminLesson(body: AdminLessonRequest) {
  return call('POST /admin/lessons', { body })
}

export function updateAdminLesson(id: number, body: AdminLessonRequest) {
  return call('PUT /admin/lessons/:id', { path: { id }, body })
}

export function deleteAdminLesson(id: number) {
  return call('DELETE /admin/lessons/:id', { path: { id } })
}

// ---------- 数据分析（dataAnalysis） ----------

export function getAdminDataAnalyses() {
  return api.get<AdminDataAnalysisListItem[]>('admin/data-analyses')
}

export function reorderAdminDataAnalyses(ids: number[]) {
  return api.put<null>('admin/data-analysis-order', { ids } satisfies ReorderDataAnalysesRequest)
}

export function getAdminDataAnalysis(id: number) {
  return api.get<AdminDataAnalysis>(`admin/data-analyses/${id}`)
}

export function createAdminDataAnalysis(title: string) {
  return api.post<AdminDataAnalysis>('admin/data-analyses', { title } satisfies CreateDataAnalysisRequest)
}

export function saveAdminDataAnalysis(id: number, body: SaveDataAnalysisRequest) {
  return api.put<AdminDataAnalysis>(`admin/data-analyses/${id}`, body)
}

export function deleteAdminDataAnalysis(id: number) {
  return api.delete<null>(`admin/data-analyses/${id}`)
}

export function uploadDataAnalysisAsset(dataAnalysisId: number, file: File) {
  const form = new window.FormData()
  form.append('file', file)
  return api.post<DataAnalysisAsset>(`admin/data-analyses/${dataAnalysisId}/assets`, form)
}

export function deleteDataAnalysisAsset(dataAnalysisId: number, assetId: number) {
  return api.delete<null>(`admin/data-analyses/${dataAnalysisId}/assets/${assetId}`)
}

export function getDataAnalysisAssetPreview(dataAnalysisId: number, assetId: number) {
  return api.get<DataAnalysisAssetPreview>(`admin/data-analyses/${dataAnalysisId}/assets/${assetId}/preview`)
}

export function dataAnalysisAssetFileUrl(dataAnalysisId: number, assetId: number) {
  return `/api/admin/data-analyses/${dataAnalysisId}/assets/${assetId}/file`
}

export function trialDataAnalysisStep(dataAnalysisId: number, body: DataAnalysisTrialRequest) {
  return api.post<DataAnalysisRunResult>(`admin/data-analyses/${dataAnalysisId}/trial`, body)
}

// ---------- 数据标注（labeling） ----------

import type { LabelingKind, SaveLabelingRequest } from '@oj2/contract'

export function getAdminLabelings() {
  return call('GET /admin/labelings')
}

export function reorderAdminLabelings(ids: number[]) {
  return call('PUT /admin/labeling-order', { body: { ids } })
}

export function getAdminLabeling(id: number) {
  return call('GET /admin/labelings/:id', { path: { id } })
}

export function createAdminLabeling(title: string, kind: LabelingKind) {
  return call('POST /admin/labelings', { body: { title, kind } })
}

export function saveAdminLabeling(id: number, body: SaveLabelingRequest) {
  return call('PUT /admin/labelings/:id', { path: { id }, body })
}

export function deleteAdminLabeling(id: number) {
  return call('DELETE /admin/labelings/:id', { path: { id } })
}

export function uploadLabelingImage(id: number, file: Blob) {
  const form = new window.FormData()
  form.append('file', file, 'image.jpg')
  return call('POST /admin/labelings/:id/images', { path: { id }, body: form })
}

// ---------- 训练模型（model-training） ----------

import type {
  AdminModelTraining,
  AdminModelTrainingListItem,
  CreateModelTrainingRequest,
  ReorderModelTrainingsRequest,
  SaveModelTrainingRequest,
} from '@oj2/contract'

export function getAdminModelTrainings() {
  return api.get<AdminModelTrainingListItem[]>('admin/model-trainings')
}

export function reorderAdminModelTrainings(ids: number[]) {
  return api.put<null>('admin/model-training-order', { ids } satisfies ReorderModelTrainingsRequest)
}

export function getAdminModelTraining(id: number) {
  return api.get<AdminModelTraining>(`admin/model-trainings/${id}`)
}

export function createAdminModelTraining(title: string) {
  return api.post<AdminModelTraining>('admin/model-trainings', { title } satisfies CreateModelTrainingRequest)
}

export function saveAdminModelTraining(id: number, body: SaveModelTrainingRequest) {
  return api.put<AdminModelTraining>(`admin/model-trainings/${id}`, body)
}

export function deleteAdminModelTraining(id: number) {
  return api.delete<null>(`admin/model-trainings/${id}`)
}
