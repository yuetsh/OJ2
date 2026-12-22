import type { FormatCodeRequest } from '@oj2/contract'
import { type LearningPeriod, type ClassPkPeriod, type RankPeriod, type RankScope, type LessonLanguage, type LessonMode } from '@oj2/contract'
import api, { call, endpointUrl } from 'utils/api'
import { authFetch } from 'utils/auth'
import { contract } from 'utils/contract'
import { toProblemRow } from 'utils/transforms'
import type { Exercise, ProblemDetail, ReactionKey, Submission, SubmissionListPayload, SubmitCodePayload } from 'utils/types'

/**
 * 题目详情 / 提交详情的 schema 按需加载，和请求并行发出。静态 import 会把 zod
 * 运行时带进首页 —— 首页、题目列表都 import 这个文件。
 * 闸门本身仍是同步的（等 schema 到了再返回），submissionDetailSchema 有 `.catch()`，
 * 放行原文和解析结果不等价，所以不能像 /me 那样改成 contractDeferred。
 */
const loadDetailSchemas = () => import('./detailSchemas')

/** 题目列表顶上那行和左栏的进度；没登录是 null */
export function getProblemProgress() {
  return call('GET /problems/progress')
}

/**
 * 「随便来一道」：当前知识点和类型里，先挑能用 language 做的、自己没做对的简单 / 中等题，
 * 返回题号。空串的参数 utils/api 会去掉
 */
export function getRandomProblem(params: { tag: string; type: string; language: string }) {
  return call('GET /problems/random', { query: params })
}

export async function getProblem(problemID: string, contestID: string) {
  const request = contestID
    ? call('GET /contests/:id/problems/:displayId', { path: { id: contestID, displayId: problemID } })
    : call('GET /problems/:displayId', { path: { displayId: problemID } })
  const [{ problemDetailSchema }, response] = await Promise.all([loadDetailSchemas(), request])
  // 形状即契约 —— 之前这里手抄了一份 camel→snake 的键名映射，抄漏一个字段就是
  // 静默 undefined。走 `contract()` 而不是裸 `parse()`：原来是
  // `problemDetailSchema.parse(v) as ProblemDetail`，`as` 把校验结果又断言回去、
  // 等于没校验，而 `parse` 抛错会让整个题目页白屏。现在形状不符时记一条控制台
  // 分歧再放行原始数据。
  const problem: ProblemDetail = contract('GET /problems/:id', problemDetailSchema, response)
  return problem
}

/** 题目页「统计」页签。problemID 是内部题号（problem.id），比赛题也能查 */
export function getProblemStats(problemID: number) {
  return call('GET /problems/:id/stats', { path: { id: problemID } })
}

/** `attempts`：带上这个人这道题交过的每一次（独立的提交详情页用，见契约 attempts） */
export async function getSubmission(id: string, attempts = false): Promise<Submission> {
  const [{ submissionDetailSchema }, response] = await Promise.all([
    loadDetailSchemas(),
    call('GET /submissions/:id', { path: { id }, query: attempts ? { attempts: '1' } : undefined }),
  ])
  return contract('GET /submissions/:id', submissionDetailSchema, response)
}

export function submitCode(data: SubmitCodePayload) {
  return call('POST /submissions', { body: data })
}

/** 后端格式化认的四种（ruff / clang-format / sqlparse），别的语言提交前不格式化 */
export function isFormatLanguage(value: string): value is FormatCodeRequest['language'] {
  return ['python', 'c', 'cpp', 'sql'].includes(value)
}

export function formatCode(data: FormatCodeRequest & { problemId: number }) {
  return call('POST /code/format', {
    body: {
      code: data.code,
      language: data.language,
      problemId: data.problemId,
    },
  })
}

export function getSubmissions(params: Partial<SubmissionListPayload>) {
  // contestId 走的是路径，page 只有前端分页器用
  const query = { ...params, contestId: undefined, page: undefined }
  return params.contestId ? call('GET /contests/:contestId/submissions', { path: { contestId: params.contestId }, query }) : call('GET /submissions', { query })
}

export function getRankOfProblem(problemId: string) {
  return call('GET /problems/:displayId/rank', { path: { displayId: problemId } })
}

export function getTodaySubmissionCount(language?: string) {
  return call('GET /submissions/today-count', { query: { language } })
}

/** 「今日提交数」标签点开的统计。公开接口，口径同那颗标签：今天 + 非比赛提交 */
export function getTodaySubmissionStatistics() {
  return call('GET /submissions/today-statistics')
}

export function adminRejudge(id: string) {
  return call('POST /submissions/:id/rejudge', { path: { id } })
}

export function getSubmissionStatistics(
  duration: { start?: string; end: string },
  problemDisplayId?: string,
  username?: string,
  /** 班级（user.class_name）精确匹配。别拿用户名前缀当班级 —— 新号不带 ks 前缀，老号 `ks231` 还会连带 2311、2312 班 */
  className?: string,
) {
  return call('GET /submissions/statistics', {
    query: { ...duration, problemDisplayId, username, className },
  })
}

/** 统计「一行一节课」的总览（没选班、没填学生和题号时）。limit 是列几节课，「再往前看」加它 */
export function getSubmissionLessons(duration: { start?: string; end: string }, limit?: number) {
  return call('GET /submissions/statistics/lessons', {
    query: { ...duration, limit },
  })
}

/** 统计页的方块串：范围内每个学生的每一次提交（口径见契约 submissionStatisticsGridSchema） */
export function getSubmissionStatisticsGrid(duration: { start?: string; end: string }, problemDisplayId?: string, username?: string, className?: string) {
  return call('GET /submissions/statistics/grid', {
    query: { ...duration, problemDisplayId, username, className },
  })
}

/**
 * 排名页的榜：本班 / 本年级 / 全服 × 这周 / 这学期 / 全部。学生看自己的班和年级，
 * 老师用 `className` 选班（不给就是最近上课的班）。`full` 把本年级 / 全服中间折起来的那段也要回来
 */
export function getRankBoard(scope: RankScope, period: RankPeriod, options: { className?: string; full?: boolean } = {}) {
  return call('GET /rankings/board', {
    query: {
      scope,
      period,
      className: options.className || undefined,
      full: options.full ? 1 : undefined,
    },
  })
}

/** 班级对抗：全服各班这学期人均做对，外加这周人均涨了多少 */
export function getClassBattle() {
  return call('GET /rankings/classes')
}

/** 班级详情（抽屉）：谁都能看，「要多关心的同学」只有老师拿得到 */
export function getClassDetail(className: string) {
  return call('GET /rankings/class-detail', { query: { className } })
}

/** 本班最近几周的每周冠军 */
export function getWeeklyChampions(className?: string) {
  return call('GET /rankings/champions', {
    query: { className: className || undefined },
  })
}

/** 老师把学生设成不计入排名 / 恢复 */
export function setRankHidden(userId: number, hidden: boolean) {
  return call('PUT /rankings/hidden/:userId', { path: { userId }, body: { hidden } })
}

/** 老师清空一个学生的个性签名 */
export function clearMood(userId: number) {
  return call('DELETE /rankings/mood/:userId', { path: { userId } })
}

/**
 * 本周进步榜。`scope` 只有两个取值，服务端认不出的一律当 global ——
 * 班级榜要求调用者有班级，教师/超管拿到的是 400，所以别在没班级时切过去。
 */
export function getWeeklyRank(scope: 'global' | 'class') {
  return call('GET /rankings/weekly', { query: { scope } })
}

/** 课堂任务（老师）。不给班级时后端猜最近两小时在交题的那个班 */
export function getTaskBoard(className?: string) {
  return call('GET /task/board', { query: { className } })
}

/** 这个班「这节课」的题（提交列表那颗按钮用）。不传班级就猜正在上课的班，和任务页一样 */
export function getClassLesson(className?: string) {
  return call('GET /task/lesson', { query: { className } })
}

/**
 * 给这个班布置今天的一节课，空数组 = 清掉这一节。`lessonId` 为 null 是今天新开一节
 * （一个班一天可以上几节内容不同的课），否则改那一节。从课件发的带上是哪一节（只在新开时记）
 */
export function setClassLesson(
  className: string,
  problemDisplayIds: string[],
  language: LessonLanguage | null,
  mode: LessonMode,
  lessonId: number | null,
  coursewareSectionId?: number,
) {
  return call('PUT /task/lesson', {
    body: {
      className,
      problemDisplayIds,
      language,
      mode,
      ...(lessonId === null ? { newLesson: true } : { lessonId }),
      ...(coursewareSectionId === undefined ? {} : { coursewareSectionId }),
    },
  })
}

/** 我的知识点地图（只有自己的，不能查别人） */
export function getKnowledgeMap() {
  return call('GET /me/knowledge')
}

/** 老师首页「今天的课」：今天在上课的每个班 */
export function getClassToday() {
  return call('GET /task/today')
}

/** 首页「上次来」卡：上次登录到这次登录之间交过什么、哪道还没做对 */
export function getLastVisit() {
  return call('GET /me/last-visit')
}

/** 班级 PK：不给班就用自己的班（老师用默认的班），只给一个班就配一个同年级的对手 */
export function getClassPk(classes: string[], period: ClassPkPeriod) {
  return call('GET /rankings/pk', {
    query: { period, ...(classes.length ? { classes: classes.join(',') } : {}) },
  })
}

export function getContestList(query: {
  offset: number
  limit: number
  keyword: string
  status: string
  /** 练习 / 期中 / 期末，或「考试」= 期中和期末 */
  tag: string
  /** 只看我交过题的 */
  joined?: boolean
}) {
  return call('GET /contests', { query: { ...query, joined: query.joined ? '1' : undefined } })
}

export function getContest(id: string) {
  return call('GET /contests/:id', { path: { id } })
}

export function getContestAccess(id: string) {
  return call('GET /contests/:id/access', { path: { id } })
}

// 注意和 GET /access 不一样：这个返回裸 true，密码错是 403 走 catch
export function checkContestPassword(contestID: string, password: string) {
  return call('POST /contests/:id/access', { path: { id: contestID }, body: { password } })
}

export async function getContestProblems(contestID: string) {
  const res = await call('GET /contests/:id/problems', { path: { id: contestID } })
  return res.map(toProblemRow)
}

export function getContestScoreboard(contestID: string) {
  return call('GET /contests/:id/scoreboard', { path: { id: contestID } })
}

export function getContestClassView(contestID: string) {
  return call('GET /contests/:id/class-view', { path: { id: contestID } })
}

export function uploadAvatar(file: File) {
  const form = new window.FormData()
  form.append('image', file)
  return call('POST /me/avatar', { body: form })
}

export function updateProfile(data: { mood?: string }) {
  return call('PUT /me/profile', { body: data })
}

export function getAnnouncementList(offset = 0, limit = 10) {
  return call('GET /announcements', { query: { limit, offset } })
}

export function getAnnouncement(id: number) {
  return call('GET /announcements/:id', { path: { id } })
}

export function getReaction(problemID: number) {
  return call('GET /problems/:id/reaction', { path: { id: problemID } })
}

export function setReaction(problemID: number, type: ReactionKey) {
  return call('POST /problems/:id/reaction', { path: { id: problemID }, body: { type } })
}

/** 个人主页那一页的数据：做对的题、四个时间、本班第几、成就，本人和老师多拿知识点和没做对的题 */
export function getProfileOverview(username: string) {
  return call('GET /profiles/:username/overview', { path: { username } })
}

/** 和看板娘的相处记录（只有自己的），主页那张卡用 */
export function getMascotJournal() {
  return call('GET /mascot/journal')
}

/** 串门：同学的小鲸鱼今天穿着什么 */
export function getMascotVisit(username: string) {
  return call('GET /mascot/of/:username', { path: { username } })
}

/** 不用图片了，退回默认头像（名字的字） */
export function resetAvatar() {
  return call('DELETE /me/avatar')
}

export function getTutorial(id: number) {
  return call('GET /tutorials/:id', { path: { id } })
}

export function getTutorials(type: 'python' | 'c') {
  return call('GET /tutorials', { query: { type } })
}

/** 智能分析整页的数据。username 只有老师传才生效，学生传了也只会拿到自己 */
export function getLearningReport(period: LearningPeriod, username?: string) {
  return call('GET /ai/report', { query: { period, username: username || undefined } })
}

/** 这个时间段上次生成的 AI 小结（老师钉住的优先），没有为 null */
export function getLatestAnalysis(period: LearningPeriod, username?: string) {
  return call('GET /ai/analysis/latest', { query: { period, username: username || undefined } })
}

/** 学生评价一条 AI 提示。id 来自 /ai/hint 流的 done 事件，可以改票 */
export function submitHintFeedback(hintId: number, helpful: boolean) {
  return call('POST /ai/hint/:id/feedback', { path: { id: hintId }, body: { helpful } })
}

// ==================== 相似题目推荐 ====================

export function getSimilarProblems(problemId: string) {
  return call('GET /problems/:displayId/similar', { path: { displayId: problemId } }).then((response) =>
    response.map((item) => ({ ...toProblemRow(item), sharedTags: item.sharedTags })),
  )
}

// ==================== 挑战 ====================

/** 几道题、某种语言下的挑战（说法、几人做到、我做到没有），见契约 problemChallengeGroupSchema */
export function getChallenges(problemIds: string[], language: string) {
  return call('GET /challenges', {
    query: { problems: problemIds.join(','), language },
  })
}

// ==================== 流程图相关API ====================

export function submitFlowchart(data: {
  problemId: number
  mermaidCode: string
  flowchartData: Record<string, unknown> // 压缩之后的，元数据太长了
}) {
  return call('POST /flowcharts', { body: data })
}

export function getFlowchartSubmission(id: string) {
  return call('GET /flowcharts/:id', { path: { id } })
}

export function getFlowchartSubmissions(params: {
  username?: string
  /** "1" = username 整名匹配，同代码提交列表 */
  exactUsername?: '1'
  className?: string
  problemDisplayId?: string
  myself?: string
  offset?: number
  limit?: number
  today?: string
  grade?: string
}) {
  return call('GET /flowcharts', { query: params })
}

export function getFlowchartStatistics(duration: { start?: string; end: string }, problemDisplayId?: string, username?: string, className?: string) {
  return call('GET /flowcharts/statistics', {
    query: { ...duration, problemDisplayId, username, className },
  })
}

export function retryFlowchartSubmission(submissionId: string) {
  return call('POST /flowcharts/:id/retry', { path: { id: submissionId } })
}

/** 自己在这道题上评完的每一次（早的在前），专题布置期内藏着的已经滤掉 */
export function getFlowchartScores(problemId: number) {
  return call('GET /problems/:id/flowchart/scores', { path: { id: problemId } })
}

// ==================== 专题相关API ====================

export function getProblemSetList(offset = 0, limit = 10, keyword = '') {
  return call('GET /problem-sets', { query: { offset, limit, keyword } })
}

export function getProblemSetDetail(id: number) {
  return call('GET /problem-sets/:id', { path: { id } })
}

export function getProblemSetProblems(problemSetId: number) {
  return call('GET /problem-sets/:id/problems', { path: { id: problemSetId } })
}

/** 首页「没做完的专题」：最多三个，最近碰过的在前 */
export function getUnfinishedProblemSets() {
  return call('GET /problem-sets/unfinished')
}

export function joinProblemSet(problemSetId: number) {
  return call('POST /problem-set-progress', { body: { problemSetId } })
}

export function getUserBadges(username?: string) {
  return call('GET /users/:username/badges', { path: { username: username ?? 'me' } })
}

/** 老师看某个班在专题里的情况；不传班级就看服务端推断的那个班 */
export function getProblemSetClassView(problemSetId: number, className = '') {
  return call('GET /problem-sets/:id/class-view', { path: { id: problemSetId }, query: { className } })
}

/** 这道题以前的代码为什么藏着：落在哪些正在布置的专题里。传主键或题号都行 */
export function getProblemSetLocks(problem: { id: number } | { displayId: string }) {
  return call('GET /problem-sets/locks', {
    query: 'id' in problem ? { problemId: problem.id } : { problemDisplayId: problem.displayId },
  })
}

/**
 * 不走 call：前端的 Exercise 按题型把 `data` 收窄成了判别联合（utils/types.ts），
 * 契约里是 Record<string, unknown>，接口表的返回类型给不了组件要的那个
 */
export function getExercises(tutorialId: number): Promise<Exercise[]> {
  return api.get<Exercise[]>(`tutorials/${tutorialId}/exercises`)
}

/**
 * 上报一次练一练的作答。`answer` 是给老师看的一句人话（「选了 A、C」），
 * 只在做错时才有意义，做对了不用带。
 *
 * 截到 200 字符再发：后端契约卡的就是 200，填空题填了一整段的话，
 * 不截就是一个 400，而学生这边什么都看不见 —— 留痕失败得静悄悄的。
 */
export function reportExerciseAttempt(exerciseId: number, payload: { correct: boolean; answer?: string }) {
  return authFetch(`/api/exercises/${exerciseId}/attempts`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      correct: payload.correct,
      answer: payload.answer?.slice(0, 200),
    }),
  }).catch(() => undefined)
}

export function getLearnProgress(type: 'python' | 'c') {
  return call('GET /learn/progress', { query: { type } })
}

/**
 * 上报自学留痕。`opened` 为真表示刚进这一课，否则只是补停留时长。
 *
 * 直接走 authFetch 而不是 utils/api，是为了 `keepalive`：离开页面那一下的最后一次上报，
 * 不带它会随页面卸载被浏览器掐掉，学生每节课的最后一段时长就永远丢了。
 * 失败一律吞掉 —— 留痕是旁路，不该让学生看到任何报错。
 */
export function reportLearnProgress(tutorialId: number, payload: { seconds: number; opened: boolean }) {
  return authFetch(`/api/tutorials/${tutorialId}/progress`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => undefined)
}

// ---------- 数据分析（dataAnalysis） ----------

export function getDataAnalyses() {
  return call('GET /data-analyses')
}

export function getDataAnalysis(id: number) {
  return call('GET /data-analyses/:id', { path: { id } })
}

export function saveDataAnalysisCode(dataAnalysisId: number, stepId: number, code: string) {
  return call('PUT /data-analyses/:id/steps/:stepId/code', { path: { id: dataAnalysisId, stepId }, body: { code } })
}

export function runDataAnalysisStep(dataAnalysisId: number, stepId: number, codes: string[], stepIds: number[]) {
  return call('POST /data-analyses/:id/steps/:stepId/run', { path: { id: dataAnalysisId, stepId }, body: { codes, stepIds } })
}

export function submitDataAnalysisOpen(dataAnalysisId: number, stepId: number, codes: string[], stepIds: number[], text: string) {
  return call('POST /data-analyses/:id/steps/:stepId/submit', { path: { id: dataAnalysisId, stepId }, body: { codes, stepIds, text } })
}

export function getDataAnalysisAssetPreviewForStudent(dataAnalysisId: number, assetId: number) {
  return call('GET /data-analyses/:id/assets/:assetId/preview', { path: { id: dataAnalysisId, assetId } })
}

export function studentDataAnalysisAssetUrl(dataAnalysisId: number, assetId: number) {
  return endpointUrl('GET /data-analyses/:id/assets/:assetId/file', { path: { id: dataAnalysisId, assetId } })
}

export function getDataAnalysisProgress(dataAnalysisId: number, className?: string | null) {
  return call('GET /data-analyses/:id/progress', { path: { id: dataAnalysisId }, query: { className } })
}

export function getDataAnalysisStudentWork(dataAnalysisId: number, userId: number) {
  return call('GET /data-analyses/:id/progress/:userId', { path: { id: dataAnalysisId, userId } })
}

export function runDataAnalysisStudentStep(dataAnalysisId: number, userId: number, stepId: number) {
  return call('POST /data-analyses/:id/progress/:userId/steps/:stepId/run', { path: { id: dataAnalysisId, userId, stepId } })
}

// ---------- 数据标注（labeling） ----------

import type { AnswerLabelingRequest } from '@oj2/contract'

export function getLabelings() {
  return call('GET /labelings')
}

export function getLabeling(id: number) {
  return call('GET /labelings/:id', { path: { id } })
}

export function answerLabeling(id: number, itemId: number, body: AnswerLabelingRequest) {
  return call('POST /labelings/:id/items/:itemId/answer', { path: { id, itemId }, body })
}

export function resetLabeling(id: number) {
  return call('POST /labelings/:id/reset', { path: { id } })
}

export function labelingImageUrl(id: number, itemId: number) {
  return endpointUrl('GET /labelings/:id/items/:itemId/image', { path: { id, itemId } })
}

export function getLabelingProgress(id: number, className?: string | null) {
  return call('GET /labelings/:id/progress', { path: { id }, query: { className } })
}

// ---------- 训练模型（model-training） ----------

import type { ModelTrainingEdits } from '@oj2/contract'

export function getModelTrainings() {
  return call('GET /model-trainings')
}

export function getModelTraining(id: number) {
  return call('GET /model-trainings/:id', { path: { id } })
}

export function saveModelTrainingWork(id: number, edits: ModelTrainingEdits) {
  return call('PUT /model-trainings/:id/work', { path: { id }, body: { edits } })
}

export function trainModelTraining(id: number, edits: ModelTrainingEdits) {
  return call('POST /model-trainings/:id/train', { path: { id }, body: { edits } })
}

export function resetModelTraining(id: number) {
  return call('POST /model-trainings/:id/reset', { path: { id } })
}

export function getModelTrainingProgress(id: number, className?: string | null) {
  return call('GET /model-trainings/:id/progress', { path: { id }, query: { className } })
}

// ---------- 课件（目录只给老师，学生只能看「学生可看」的） ----------

export function getCoursewareBooks() {
  return call('GET /courseware/books')
}

export function getCoursewareOutline(id: number) {
  return call('GET /courseware/books/:id', { path: { id } })
}

export function getCoursewareItem(id: number) {
  return call('GET /courseware/items/:id', { path: { id } })
}

export function setCoursewareVisibility(id: number, studentVisible: boolean) {
  return call('PUT /courseware/items/:id/visibility', { path: { id }, body: { studentVisible } })
}

/** 学生看得到的课件，自学首页列 */
export function getOpenCoursewares() {
  return call('GET /courseware/open')
}

/**
 * 取放映用的文件。不走 call：回的是网页本身不是 JSON 信封。authFetch 带 token；
 * 浏览器自己会带 If-None-Match，没变就走本地缓存（后端回 304）
 */
export async function fetchCoursewareFile(id: number) {
  const response = await authFetch(endpointUrl('GET /courseware/files/:id', { path: { id } }))
  if (response.ok) return response.blob()
  const payload = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
  throw new Error(payload?.error?.message ?? `课件取不到（${response.status}）`)
}
