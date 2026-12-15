import { diffFix, TRIAL_ADMIN_MAX_CASES, type RunnableLanguage } from '@oj2/contract'
import { formatCodeLikeSubmit } from 'admin/api'
import { errorCode } from 'utils/api'
import { SubmissionStatus } from 'utils/constants'
import { trialRun } from 'utils/judge'
import { wrapWithTemplate, type TemplateParts } from './codeTemplate'

/**
 * 改错题出题页要跑代码的那几项检查（设计 docs/specs/2026-12-15-fix-problem-design.md 第 7 节），
 * 按语言各一份：
 *
 * - **排版**：学生每次提交前代码都会被自动排版。原始代码要是没按排版后的样子写，学生改好一交，
 *   没动的行也被排版改掉、算成改过。检查的是两件事：
 *   1. 原始代码自己排一遍有没有变化（变了就给「排好版」按钮）。走和学生提交同一个排版：
 *      C / C++ 编不过时原样退回、Python 有语法错误时不排 —— bug 常常就是这个，这时没法直接排，
 *      也就不给按钮（直接排的话 clang-format 会把少分号的那行和下一行并成一行，越帮越忙）；
 *   2. **标准答案排版之后**和原始代码差几行。这正是学生改好、排版、提交时会遇到的情况，
 *      原始代码编不过、有语法错误时也查得了（标准答案是好的）。
 * - **在测试数据上是不是真有错**：拿原始代码（套上 PREPEND / APPEND）跑每组测试数据，
 *   和标准答案跑出来的输出比。全对说明 bug 没埋进去。
 *
 * 纯计算的那几条（每种语言都写了、标准答案排版前改了几行）在 detail.vue 的待办清单里直接算。
 */
export interface FixFormatResult {
  /** 原始代码排一遍的样子；排不了、或者排完没变化是 null */
  formatted: string | null
  /** 原始代码排不了（Python 语法错误；C / C++ 编不过是原样退回，分不出来，不算在这里）。没有标准答案时就查不了排版 */
  unformattable: boolean
  /** 排版工具本身出了问题（后端没装 ruff / clang-format 之类），这一项没查 —— 不拦保存，学生那边同样排不了 */
  toolDown: boolean
  /** 标准答案排版之后和原始代码差几行；没有标准答案、或标准答案排不了是 null */
  answerChanged: number | null
}

export type FixFormatCheck = { state: 'checking' } | ({ state: 'done' } & FixFormatResult)

export type FixRunCheck =
  | { state: 'checking' }
  | { state: 'fails'; wrong: number; total: number }
  | { state: 'all-pass'; total: number }
  | { state: 'compile-error' }
  | { state: 'unknown' }

export interface FixLanguageCheck {
  format: FixFormatCheck
  run: FixRunCheck
}

export interface FixCheckInput {
  enabled: boolean
  languages: RunnableLanguage[]
  templates: Record<RunnableLanguage, TemplateParts>
  answers: Record<RunnableLanguage, string>
  /** 拿来跑的测试数据：输入和标准答案跑出来（或手写）的正确输出 */
  cases: { input: string; output: string }[]
}

const FORMAT_LANGUAGE = { Python: 'python', C: 'c', 'C++': 'cpp' } as const

type FormatOutcome = { code: string } | { syntax: true } | { toolDown: true }

/** 排一遍。语法错误和工具出问题要分开：前者是原始代码的事，后者谁都排不了（学生提交时也是原样交上去） */
async function tryFormat(code: string, language: RunnableLanguage): Promise<FormatOutcome> {
  try {
    return { code: (await formatCodeLikeSubmit(code, FORMAT_LANGUAGE[language])).code }
  } catch (e) {
    return errorCode(e) === 'syntax-error' ? { syntax: true } : { toolDown: true }
  }
}

async function checkFormat(template: string, answer: string, language: RunnableLanguage): Promise<FixFormatCheck> {
  const [ofTemplate, ofAnswer] = await Promise.all([tryFormat(template, language), answer.trim() ? tryFormat(answer, language) : null])
  // C / C++ 编不过时排版接口原样退回，和「本来就排好了」分不开 —— 原样退回的时候 diffFix 也是 0，按排好了算，
  // 有标准答案时 answerChanged 照样兜得住
  const formatted = 'code' in ofTemplate && diffFix(template, ofTemplate.code, language).changed > 0 ? ofTemplate.code.replace(/\s+$/, '') : null
  return {
    state: 'done',
    formatted,
    unformattable: 'syntax' in ofTemplate,
    toolDown: 'toolDown' in ofTemplate || (ofAnswer !== null && 'toolDown' in ofAnswer),
    answerChanged: ofAnswer && 'code' in ofAnswer ? diffFix(template, ofAnswer.code, language).changed : null,
  }
}

async function checkRun(parts: TemplateParts, language: RunnableLanguage, cases: FixCheckInput['cases']): Promise<FixRunCheck> {
  if (!cases.length) return { state: 'unknown' }
  const code = wrapWithTemplate(parts.template, parts)
  let wrong = 0
  try {
    for (let start = 0; start < cases.length; start += TRIAL_ADMIN_MAX_CASES) {
      const batch = cases.slice(start, start + TRIAL_ADMIN_MAX_CASES)
      // 带上正确输出，判题机直接比，回的 result 就是这组对没对
      const response = await trialRun({ language, code, cases: batch.map((c) => ({ input: c.input, output: c.output })) })
      if (response.status === 'compile-error') return { state: 'compile-error' }
      // 死循环在不停打印：肯定不对
      if (response.status === 'too-much-output') return { state: 'fails', wrong: cases.length, total: cases.length }
      wrong += response.cases.filter((c) => c.result !== SubmissionStatus.accepted).length
    }
  } catch {
    return { state: 'unknown' }
  }
  return wrong > 0 ? { state: 'fails', wrong, total: cases.length } : { state: 'all-pass', total: cases.length }
}

export function useFixChecks(input: () => FixCheckInput) {
  const checks = ref<Partial<Record<RunnableLanguage, FixLanguageCheck>>>({})
  /** 每种语言最近一次开跑的是哪一份（原始代码 + 测试数据），晚回来的旧结果对不上就丢掉 */
  const startedFor: Partial<Record<RunnableLanguage, { format: string; run: string }>> = {}

  function update() {
    const { enabled, languages, templates, answers, cases } = input()
    if (!enabled) {
      checks.value = {}
      for (const key of Object.keys(startedFor)) delete startedFor[key as RunnableLanguage]
      return
    }
    const next: Partial<Record<RunnableLanguage, FixLanguageCheck>> = {}
    for (const language of languages) {
      const parts = templates[language]
      if (!parts.template.trim()) continue
      const formatKey = JSON.stringify([parts.template, answers[language]])
      const runKey = JSON.stringify([parts, cases])
      const previous = checks.value[language]
      const started = startedFor[language]
      const check: FixLanguageCheck = {
        format: previous && started?.format === formatKey ? previous.format : { state: 'checking' },
        run: previous && started?.run === runKey ? previous.run : { state: 'checking' },
      }
      next[language] = check
      if (started?.format !== formatKey) {
        void checkFormat(parts.template, answers[language], language).then((result) => {
          if (startedFor[language]?.format !== formatKey || !checks.value[language]) return
          checks.value[language] = { ...checks.value[language]!, format: result }
        })
      }
      if (started?.run !== runKey) {
        void checkRun({ ...parts }, language, cases).then((result) => {
          if (startedFor[language]?.run !== runKey || !checks.value[language]) return
          checks.value[language] = { ...checks.value[language]!, run: result }
        })
      }
      startedFor[language] = { format: formatKey, run: runKey }
    }
    for (const key of Object.keys(startedFor) as RunnableLanguage[]) {
      if (!next[key]) delete startedFor[key]
    }
    checks.value = next
  }

  // 老师在打字：停下来 800ms 再查，别每敲一个字就排一次版、跑一遍测试数据
  watchDebounced(() => JSON.stringify(input()), update, { debounce: 800, immediate: true })

  return checks
}
