import { diffFix } from '@oj2/contract'
import { defineStore } from 'pinia'
import { errorCode, errorMessage } from 'utils/api'
import { formatCode, isFormatLanguage, submitCode } from 'oj/api'
import { useCodeStore } from 'oj/store/code'
import { useProblemStore } from 'oj/store/problem'
import { useSubmissionMonitor } from 'oj/problem/composables/useSubmissionMonitor'
import { useSubmissionHint } from 'oj/problem/composables/useSubmissionHint'
import { useTrialRun } from 'oj/problem/composables/useTrialRun'
import { restartEditTrace, snapshotEditTrace } from 'oj/problem/utils/editTrace'
import { fixOriginal } from 'oj/problem/composables/fixState'
import { useCollabStore } from 'shared/store/collab'
import { LANGUAGE_FORMAT_VALUE } from 'utils/constants'
import type { SubmitCodePayload } from 'utils/types'

/**
 * 题目页上「这一次提交」的全部状态：正在跟的那条提交、判题跟踪（WebSocket + 轮询）、
 * 提交前语法检查的错误、5 秒冷却、AI 提示。
 *
 * 原来它们都长在提交按钮那个组件（SubmitCode）里，而那个组件在编辑器的工具栏里 ——
 * 手机上交完切到「描述」页签（Naive 的页签默认切走即卸载）、桌面切到「题目 / 自测」
 * 模式，编辑器一卸载，判题结果、AI 提示、失败计数、通过后的点评和回专题全都丢了。
 * 挪到 store 之后组件卸了再挂回来，状态还在。
 *
 * 判完之后「该发生什么」（失败计数、标成已解决、烟花、点评、回专题）不在这里，
 * 在页面这一层的 SubmissionEffects —— 它们要路由守卫和弹窗，得挂在一直在的组件上。
 */
export type ResultSegment = 'submit' | 'samples' | 'custom'

export const useSubmissionStore = defineStore('submission', () => {
  const problemStore = useProblemStore()
  const codeStore = useCodeStore()
  const collabStore = useCollabStore()

  const monitor = useSubmissionMonitor()
  const hint = useSubmissionHint()
  const trial = useTrialRun()

  /**
   * 有新结果要给学生看了（交上去、或者语法检查没过）就 +1。题目页看着它把左栏切到
   * 「结果」页签 —— store 不管页签，只说「该看结果了」。
   */
  const resultSeq = ref(0)
  /** 「结果」页签里看哪一段：提交结果 / 运行例子 / 自己输入 */
  const resultSegment = ref<ResultSegment>('submit')
  function revealResult(segment: ResultSegment = 'submit') {
    resultSegment.value = segment
    resultSeq.value++
  }

  /**
   * 用题目里的例子试跑（本站判题机），不算提交。
   *
   * 跑之前先整理一遍格式，和提交前那一遍是同一个：不少学生是先运行例子、对了再交，
   * 原来交完代码才突然变样；现在运行例子时就整理好，交的时候已经没什么可改的了。
   * 先整理再跑（而不是跑完再整理），报错里的行号才和编辑器里的对得上。
   * 有语法错误就不整理、原样跑，错误由试跑照常报出来。
   */
  function runSamples() {
    const problem = problemStore.problem
    if (!problem?.samples.length) return
    revealResult('samples')
    const clicked = { ...codeStore.code }
    trial.runSamples(
      async () => {
        await tidyCode(problem.id)
        // 整理那一会儿换了语言（比如切成了流程图）：还跑点的时候那一份
        return codeStore.code.language === clicked.language ? { ...codeStore.code } : clicked
      },
      { problemId: problem.id, contestId: problem.contestId },
      problem.samples,
    )
  }

  /** 用「自己输入」框里的数据跑一次 */
  function runCustom() {
    const problem = problemStore.problem
    if (!problem) return
    revealResult('custom')
    trial.runCustom({ ...codeStore.code }, { problemId: problem.id, contestId: problem.contestId })
  }
  /**
   * 测试点一格一格亮（结果页签里的 CaseBlocks）只播一次，而且只播这一页上刚交、刚判完的那条：
   * 刷新、切页签回来、看以前的提交都直接全亮。系统设了「减少动画」的不播。
   * 烟花（SubmissionEffects）按同一个判断决定要不要等方块亮完
   */
  const reducedMotion = usePreferredReducedMotion()
  const revealedCases = new Set<string>()
  function shouldRevealCases(id: string | undefined) {
    return !!id && reducedMotion.value !== 'reduce' && id === monitor.submissionId.value && !revealedCases.has(id)
  }
  function markCasesRevealed(id: string) {
    revealedCases.add(id)
  }

  const isFormatting = ref(false)
  const isSubmittingRequest = ref(false)

  /**
   * 提交前语法检查查出来的错误（CPython 的报错原文），有它时结果面板显示中文说明、
   * 不显示上一次的判题结果。这次没交上去，所以不是一条提交、也不数进失败次数。
   *
   * 检查在服务端做（`/code/format` 里先用 CPython 编译一遍），原来是浏览器里的 Skulpt：
   * 那个只能报「第 N 行有错」，而且要下载 ~226KB。
   */
  const syntaxErrorInfo = ref('')

  /**
   * 改错题改多了、没交上去（设计 docs/specs/2026-12-15-fix-problem-design.md 4.3）：不是一条提交、
   * 不数进失败次数，和语法错误同一类。提交按钮在改多了的时候本来就点不了，会走到这里的是
   * 「排版把一行拆成了两行」（`split`）和后端复核拒收的那种
   */
  const fixRejected = ref<{ changed: number; max: number; split: boolean } | null>(null)

  /** 这份代码在改错题上改了几行；不是改错题（或这门语言没有原始代码）是 null */
  function fixChanges(code: string, language: typeof codeStore.code.language) {
    const problem = problemStore.problem
    const original = fixOriginal(problem, language)
    if (original === null || !problem || problem.fixMaxLines === null) return null
    return { changed: diffFix(original, code, language).changed, max: problem.fixMaxLines }
  }

  /**
   * 整理编辑器里的代码（Python 用 ruff，C/C++ 用 clang-format，SQL 用 sqlparse），
   * 有变化就写回编辑器。提交前、运行例子前各走一遍，都是静默的，不提示学生。
   *
   * Python 在整理之前先由服务端的 CPython 查一遍语法，有错返回报错原文；
   * C / C++ 编不过就原样返回（格式化会把错的几行并成一行）。
   * 整理工具出问题（server-error / 网络异常）静默当没整理。
   */
  type TidyOutcome = 'done' | 'stale' | { syntaxError: string }
  /** 正在进行的那一次整理 */
  let tidying: Promise<TidyOutcome> | null = null
  /**
   * 上一次整理完的样子。编辑器里还是这份就不用再整理：运行例子时整理过、之后没再改，
   * 提交时直接交，不再等一次整理的请求。只记整理成功的（工具出错那次不算整理过）
   */
  let lastTidied: { problemId: number; language: string; code: string } | null = null
  async function tidyCode(problemId: number): Promise<TidyOutcome> {
    // 另一边正在整理（运行例子还没整理完就点了提交）：等它整理完，再按整理后的代码来。
    // 不等的话这边交的是原样，交完那边才把编辑器改掉
    while (tidying) await tidying
    const run = requestTidy(problemId)
    tidying = run
    try {
      return await run
    } finally {
      // 只清自己那一次：等着的那边可能已经接着开了下一次
      if (tidying === run) tidying = null
    }
  }
  async function requestTidy(problemId: number): Promise<TidyOutcome> {
    const { language, value: original } = codeStore.code
    const formatLang = LANGUAGE_FORMAT_VALUE[language]
    if (!isFormatLanguage(formatLang)) return 'done'
    if (lastTidied && lastTidied.problemId === problemId && lastTidied.language === language && lastTidied.code === original) return 'done'
    const stale = () => problemStore.problem?.id !== problemId
    try {
      const res = await formatCode({ code: original, language: formatLang, problemId })
      if (stale()) return 'stale'
      // 等回包的这一会儿学生又改了代码：不拿旧代码整理出来的结果盖掉
      if (codeStore.code.value !== original || codeStore.code.language !== language) return 'done'
      lastTidied = { problemId, language, code: res.code }
      if (res.code !== original) codeStore.setCode(res.code)
      return 'done'
    } catch (e) {
      if (stale()) return 'stale'
      // 仅 Python 会出现：message 是 CPython 的报错原文
      if (errorCode(e) === 'syntax-error') return { syntaxError: errorMessage(e) }
      return 'done'
    }
  }

  const { start: startCooldown, isPending: isCooldown } = useTimeout(5000, {
    controls: true,
    immediate: false,
  })

  /**
   * 交一次。`contestId` / `problemSetId` 是路由参数（空串 = 不是从那个入口进来的），
   * 由调用方给：store 不看路由。
   */
  async function submit(entry: { contestId: string; problemSetId: string }) {
    const problem = problemStore.problem
    if (!problem) return
    // 格式化、提交都要等请求回来，这中间学生可能已经点了「下一题」或课堂条上的别的题。
    // 换了题就什么都别再写：不然 A 格式化好的代码会盖掉 B 的编辑器（连带 B 的草稿），
    // 或者开始跟 A 的那条提交，A 判对了却把 B 标成已解决、弹 B 的点评
    const stale = () => problemStore.problem?.id !== problem.id
    syntaxErrorInfo.value = ''
    fixRejected.value = null
    // 排版之前改了几行：排版之后超了、排版之前没超，说明是排版把一行拆成了两行
    const fixBefore = fixChanges(codeStore.code.value, codeStore.code.language)

    // 0. 提交前自动整理格式（见 tidyCode）。Python 有语法错误就不提交
    isFormatting.value = true
    const tidied = await tidyCode(problem.id).finally(() => (isFormatting.value = false))
    if (tidied === 'stale') return
    if (typeof tidied === 'object') {
      // CPython 的报错原文，交给 CompileErrorExplain 翻译
      syntaxErrorInfo.value = tidied.syntaxError
      revealResult()
      return
    }

    // 0.5 改错题：排版之后再数一遍改了几行，超了就不交（后端还会复核一次，那一道只防直接发请求）
    const fixAfter = fixChanges(codeStore.code.value, codeStore.code.language)
    if (fixAfter && fixAfter.changed > fixAfter.max) {
      fixRejected.value = { ...fixAfter, split: !!fixBefore && fixBefore.changed <= fixBefore.max }
      revealResult()
      return
    }

    // 1. 构建提交数据
    const data: SubmitCodePayload = {
      problemId: problem.id,
      language: codeStore.code.language,
      code: codeStore.code.value,
      // 编辑过程信号，见 utils/editTrace.ts。协作的判断和 ProblemEditor 的 collabHere
      // （teacherCollab.ts 的 useCollabHere）同一个口径：比赛入口不算协作
      trace: snapshotEditTrace(!entry.contestId && collabStore.room !== null && collabStore.room.problemId === problem._id),
    }
    if (entry.contestId) {
      data.contestId = parseInt(entry.contestId)
    }
    // 从专题入口进来的，把来源专题一起报上去：提交列表要据此标出「来自专题」。
    // 只是来源标记，专题进度仍由后端判完之后自己记账（judge/run.ts）
    if (entry.problemSetId) {
      data.problemSetId = parseInt(entry.problemSetId)
    }
    // 2. 提交代码到后端
    isSubmittingRequest.value = true
    try {
      let res: Awaited<ReturnType<typeof submitCode>>
      try {
        res = await submitCode(data)
      } catch (e) {
        // 后端按它那一份算超了（前端这边没拦住）：一样当「没交上」给学生看，不弹通用的报错
        if (errorCode(e) !== 'too-many-changes' || stale()) throw e
        const counted = fixChanges(data.code, data.language)
        fixRejected.value = { changed: counted?.changed ?? 0, max: counted?.max ?? problem.fixMaxLines ?? 0, split: false }
        revealResult()
        return
      }
      console.log(`[Submit] 代码已提交: ID=${res.submissionId}`)
      // 这条照常判完落库、题库里查得到，只是这一页已经换了题，不再跟
      if (stale()) return
      // 交上了才清零；被限流 / 网络失败的话这一段接着记，下次提交一起报
      restartEditTrace(codeStore.code.value.length)

      // 3. 启动冷却 + 监控
      startCooldown()
      monitor.startMonitoring(res.submissionId)
      revealResult()
    } finally {
      isSubmittingRequest.value = false
    }
  }

  /**
   * 收掉这一道题的所有东西：语法错误、还在跟的那条提交、AI 提示。
   * 提交本身照常判完落库，只是这边不再跟 —— 不然上一道还在判的那条判完，
   * 会把**新题**标成已解决。
   */
  function reset() {
    syntaxErrorInfo.value = ''
    fixRejected.value = null
    resultSegment.value = 'submit'
    monitor.reset()
    hint.clearHint()
    trial.resetTrial()
  }

  // 题目页换题是同一个组件复用（顶栏题号直达、「下一题」都只换路由参数）
  watch(
    () => problemStore.problem?._id,
    (next, previous) => {
      if (!previous || next === previous) return
      reset()
    },
  )

  // 换了一次提交就清掉上一次的 AI 提示，否则新结果底下挂着上一次的提示，
  // 而「让 AI 分析」按钮已经被藏了，学生没法重新分析
  watch(() => monitor.submission.value?.id, hint.clearHint)

  return {
    submission: monitor.submission,
    judging: monitor.judging,
    pending: monitor.pending,
    submitting: monitor.submitting,
    resultSeq,
    resultSegment,
    revealResult,
    shouldRevealCases,
    markCasesRevealed,
    runSamples,
    runCustom,
    isFormatting,
    isSubmittingRequest,
    syntaxErrorInfo,
    fixRejected,
    isCooldown,
    submit,
    reset,
    // markRaw：不让 store 把它包成 reactive，组件解构出来的还是 ref
    hint: markRaw(hint),
    trial: markRaw(trial),
  }
})
