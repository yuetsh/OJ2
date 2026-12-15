import { diffFix } from '@oj2/contract'
import { useCodeStore } from 'oj/store/code'
import { useProblemStore } from 'oj/store/problem'
import type { LANGUAGE, ProblemDetail } from 'utils/types'

/**
 * 改错题（设计 docs/specs/2026-12-15-fix-problem-design.md）要改的原始代码：这门语言的
 * 代码模板。不是改错题、或者这门语言没配模板（流程图、SQL）是 null
 */
export function fixOriginal(problem: ProblemDetail | null | undefined, language: LANGUAGE): string | null {
  if (!problem || problem.fixMaxLines === null) return null
  return problem.template[language] ?? null
}

export interface FixState {
  max: number
  changed: number
  /** 改多了：提交按钮不能点 */
  over: boolean
}

/**
 * 当前编辑器里的代码改了几行。和提交接口复核的是同一个函数（契约 diffFix），
 * 只是这里拿的是排版之前的代码 —— 排版之后提交前还会再算一次（submission store）
 */
export function useFixState() {
  const problemStore = useProblemStore()
  const codeStore = useCodeStore()
  return computed<FixState | null>(() => {
    const problem = problemStore.problem
    const original = fixOriginal(problem, codeStore.code.language)
    if (!problem || problem.fixMaxLines === null || original === null) return null
    const { changed } = diffFix(original, codeStore.code.value, codeStore.code.language)
    return { max: problem.fixMaxLines, changed, over: changed > problem.fixMaxLines }
  })
}
