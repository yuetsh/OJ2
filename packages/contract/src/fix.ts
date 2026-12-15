/**
 * 改错题：学生在老师给的有错的程序（代码模板的 TEMPLATE 段）上改，最多改 N 行
 * （`problem.fix_max_lines`）。设计见 docs/specs/2026-12-15-fix-problem-design.md 第 4 节。
 *
 * 「改了几行」前后端共用这一份：前端拿它做编辑器侧边的标记和「已改 x / N 行」，
 * 提交接口拿它复核。两边各写一份的话，迟早出现「前端说 2 行、后端说 3 行」。
 */

/** 后台能填的「最多改几行」上限。再多就和重写差不多了 */
export const FIX_MAX_LINES_LIMIT = 10

/**
 * 改错题的 AI 提示最高到哪一级：0 =「反问」。「定位」直接说出错的那行，「示例」给出改好的那一行，
 * 对改错题都等于给答案（设计 6.1）。编译错误那档不在阶梯上，改错题在 `POST /ai/hint` 里直接不给
 */
export const FIX_HINT_MAX_LEVEL = 0

/**
 * 一行规范化成拿来比较的样子。只宽容排版工具会动到「没改的行」的那几处：
 *
 * - 行尾空白一律不算（空行在 splitLines 里整行丢掉：ruff 会按上下文增删空行）。
 * - C / C++：行首缩进不算、行内连续空白当一个空格。clang-format（LLVM 风格默认对齐尾注释）
 *   改一行会顺带把相邻几行 `//` 前的空格数重排，不压的话没动的行也算改了。
 * - Python：其余**原样比**。缩进就是逻辑（「把 print 移出循环」必须算一行），
 *   行内空格也不压，不然只改字符串里空格的格式类 bug 会算成 0 行、编辑器上也标不出来。
 */
function normalizeLine(line: string, language: string) {
  const trimmed = line.replace(/\s+$/, '')
  if (language === 'C' || language === 'C++') return trimmed.trim().replace(/\s+/g, ' ')
  return trimmed
}

/** 非空行：规范化之后的内容，和它在原文里是第几行（0 起） */
function splitLines(code: string, language: string) {
  const lines: { text: string; at: number }[] = []
  code
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((raw, at) => {
      const text = normalizeLine(raw, language)
      if (text.trim()) lines.push({ text, at })
    })
  return lines
}

export interface FixDiff {
  /** 改了几行：每段改动算 max(删掉的行数, 加上的行数) */
  changed: number
  /** 学生代码里改过 / 加上的行（0 起），编辑器在这些行旁标竖条 */
  changedLines: number[]
  /**
   * 只删不加的那几段，删在学生代码的哪一行**前面**（0 起；删在末尾时等于总行数）。
   * 编辑器在这里画一个小三角
   */
  deletedBefore: number[]
}

/** 两边都超过这么多格就不逐行比了（学生贴进来一大段，反正远远超限） */
const MAX_CELLS = 4_000_000

/**
 * 学生代码和原始代码差了几行：两边规范化之后做逐行最长公共子序列，
 * 夹在两个对上的行之间的那一段算一段改动。
 *
 * | 改一行 | 1 | 删一行 | 1 | 加一行 | 1 | 一行拆成两行 | 2 | 改了相邻三行 | 3 |
 */
export function diffFix(original: string, code: string, language: string): FixDiff {
  const a = splitLines(original, language)
  const b = splitLines(code, language)
  const n = a.length
  const m = b.length
  const codeLineCount = code.replace(/\r\n?/g, '\n').split('\n').length

  if ((n + 1) * (m + 1) > MAX_CELLS) {
    return { changed: Math.max(n, m), changedLines: b.map((line) => line.at), deletedBefore: [] }
  }

  // lcs[i][j] = a[..i) 和 b[..j) 的最长公共子序列长度，拍平成一维。
  // 从**后往前**对齐：能对上的行优先对后面的。C 里学生在块尾加一段 `if (…) { … }`，加的那段以 `}` 结尾、
  // 后面紧跟原来的 `}` —— 从前往后对会先对上加的那个 `}`，蓝条标到后面那个 `}` 上，看着像改错了地方
  const width = m + 1
  const lcs = new Uint32Array((n + 1) * width)
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      lcs[i * width + j] = a[i - 1]!.text === b[j - 1]!.text ? lcs[(i - 1) * width + j - 1]! + 1 : Math.max(lcs[(i - 1) * width + j]!, lcs[i * width + j - 1]!)
    }
  }
  /** 对齐结果，从前往后：'=' 对上、'+' 学生加的（带行号）、'-' 原始代码删掉的 */
  const ops: ({ op: '=' | '+'; at: number } | { op: '-' })[] = []
  for (let i = n, j = m; i > 0 || j > 0;) {
    if (i > 0 && j > 0 && a[i - 1]!.text === b[j - 1]!.text) {
      ops.push({ op: '=', at: b[j - 1]!.at })
      i--
      j--
    } else if (j > 0 && (i === 0 || lcs[i * width + j - 1]! >= lcs[(i - 1) * width + j]!)) {
      ops.push({ op: '+', at: b[j - 1]!.at })
      j--
    } else {
      ops.push({ op: '-' })
      i--
    }
  }
  ops.reverse()

  let changed = 0
  const changedLines: number[] = []
  const deletedBefore: number[] = []
  let removed = 0
  let added: number[] = []
  /** 一段改动结束（碰到对上的行或者走到头）：记账。`nextAt` 是这段后面那一行在学生代码里的行号 */
  const flush = (nextAt: number) => {
    if (removed === 0 && added.length === 0) return
    changed += Math.max(removed, added.length)
    changedLines.push(...added)
    if (added.length === 0) deletedBefore.push(nextAt)
    removed = 0
    added = []
  }

  for (const step of ops) {
    if (step.op === '=') flush(step.at)
    else if (step.op === '+') added.push(step.at)
    else removed++
  }
  flush(codeLineCount)

  return { changed, changedLines, deletedBefore }
}
