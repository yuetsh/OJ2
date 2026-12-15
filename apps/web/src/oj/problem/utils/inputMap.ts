import type { RuntimeErrorInfo } from './runtimeError'

/**
 * 输入读错了的「对照图」：把例子输入的每一行和代码里读它的那个 input() 连起来，
 * 指出哪一行对不上，再给出改好的那一行（照抄就能用，变量名用学生自己的）。
 *
 * 为什么不只写一句话：「读到的内容不是一个整数，常见原因：一行里输入了好几个数……」学生反馈看不懂 ——
 * 要自己弄明白「读到的内容」是什么、从几个原因里猜是哪一个、再把「用 split() 拆开」翻成代码。
 * 这三步都能替学生做：例子的输入是公开的，出错的是哪一行诊断里有，拿例子一对就知道是哪个原因。
 *
 * 照本机生产快照里 512 条输入相关的运行错误定的（2026-12）：
 * - int() 转换失败：一半以上是输入本来就是文字（name = int(input())，例子是「珍珠」），
 *   其次是一行两个数写成了两个 int(input())
 * - 拆出来的个数对不上：a, b, c, d = input().split() 而第 4 个在下一行；split() 写成 strip()
 * - input() 用多了：多半是题目根本没有输入（例子写着「本题没有输入数据」）
 *
 * **只说例子上看得到的**：拿例子一对，对不出毛病（错在没公开的测试点上）就返回 null，
 * 页面照旧给 runtimeError.ts 的那句通用说明。只认从上往下直接执行的读法：第一个缩进里的、
 * 推导式里的 input() 之后，第几个 input() 读第几行就说不准了，后面的都不连。
 * 题目模板拼在前面的代码里没有 input()（2026-12 全库 0 道），不用扣。
 */

export interface InputSource {
  /** 「例子 1 的输入」「你填的输入」 */
  label: string
  text: string
}

export interface MapRow {
  /** 输入的第几行（从 1 起）；null：这个 input() 已经没有可读的了 */
  inputLine: number | null
  /** inputLine 为 null 时：它本来要读第几行（「没有第 2 行」） */
  wantLine?: number
  /** 这一行按空格拆开的几段；inputLine 为 null 时是空的 */
  tokens: string[]
  /** 读它的代码在第几行；null：这一行输入没有 input() 去读 */
  codeLine: number | null
  code: string
  /** 出错的就是这一行 */
  bad: boolean
  /** 箭头旁边的小字：「2 个数」「是文字」「没有了」 */
  note?: string
}

/**
 * 把第 from～to 行（含）换成这几行。一行换成两行（a, b, c, d 拆到两行输入上）、
 * 两行并成一行（两个 int(input()) 并成一个 map）、连着几行一起改（三个 input() 都套上 int()）都是它
 */
export interface InputFix {
  from: number
  to: number
  lines: string[]
}

export type InputMascot =
  | { situation: 'input.manyOnLine'; vars: { line: number; n: number } }
  | { situation: 'input.isText'; vars: { line: number; text: string } }
  | { situation: 'input.decimal'; vars: { line: number } }
  | { situation: 'input.count'; vars: { line: number; n: number; m: number } }
  | { situation: 'input.needSplit'; vars: { line: number } }
  | { situation: 'input.noInput'; vars: Record<string, never> }
  | { situation: 'input.tooMany'; vars: { line: number; n: number } }
  | { situation: 'input.notConverted'; vars: { line: number; name: string } }

export interface InputDiagnosis {
  /** 黄色小节标题，一句话说清楚 */
  title: string
  /** 标题下面补一句（可以没有） */
  detail?: string
  source: InputSource
  rows: MapRow[]
  fix: InputFix | null
  mascot: InputMascot
}

type Conv = 'int' | 'float' | 'eval'

/** 一个 input() 的写法 */
type ReadForm =
  /** x = input() / x = input().strip() */
  | { kind: 'raw'; targets: string[] }
  /** x = int(input()) */
  | { kind: 'conv'; targets: string[]; conv: Conv }
  /** a, b = input().split() / a, b = map(int, input().split()) / x = list(map(...)) */
  | { kind: 'split'; targets: string[]; conv: Conv | null; list: boolean }
  /** int(input().split()) */
  | { kind: 'convSplit'; targets: string[]; conv: 'int' | 'float' }
  /** int(input()).split() */
  | { kind: 'convThenSplit'; targets: string[]; conv: 'int' | 'float' }
  /** 认不出来，但确实读了一行 */
  | { kind: 'other'; targets: string[] }

interface Read {
  /** 第几行代码（从 1 起） */
  line: number
  code: string
  indent: string
  form: ReadForm
}

const NAME = '[A-Za-z_]\\w*'
const TARGETS = new RegExp(`^(\\s*)(${NAME}(?:\\s*,\\s*${NAME})*)\\s*=(?!=)\\s*(.+?)\\s*$`)

/**
 * 右边的写法 → ReadForm（targets 另外填）。先把 input("提示") 收成 input()、split(" ") 收成 split()、
 * .strip() 去掉，剩下的没有引号了，空白全删掉再比
 */
type FormShape = ReadForm extends infer F ? (F extends unknown ? Omit<F, 'targets'> : never) : never

function rhsForm(rhs: string): FormShape | null {
  const s = rhs
    .replace(/\binput\(\s*[fr]?(["'])[^"'\n]*\1\s*\)/g, 'input()')
    .replace(/\.split\(\s*(["'])\s?\1\s*\)/g, '.split()')
    .replace(/\.strip\(\s*\)/g, '')
  if (/["']/.test(s)) return null
  const t = s.replace(/\s+/g, '')
  let m: RegExpMatchArray | null
  if (t === 'input()') return { kind: 'raw' }
  if ((m = t.match(/^(int|float|eval)\(input\(\)\)$/))) return { kind: 'conv', conv: m[1] as Conv }
  if (t === 'input().split()') return { kind: 'split', conv: null, list: false }
  if ((m = t.match(/^map\((int|float),input\(\)\.split\(\)\)$/))) return { kind: 'split', conv: m[1] as Conv, list: false }
  if ((m = t.match(/^list\(map\((int|float),input\(\)\.split\(\)\)\)$/))) return { kind: 'split', conv: m[1] as Conv, list: true }
  if ((m = t.match(/^\[(int|float)\((\w+)\)for(\w+)ininput\(\)\.split\(\)\]$/)) && m[2] === m[3]) {
    return { kind: 'split', conv: m[1] as Conv, list: true }
  }
  if ((m = t.match(/^(int|float)\(input\(\)\.split\(\)\)$/))) return { kind: 'convSplit', conv: m[1] as 'int' | 'float' }
  if ((m = t.match(/^(int|float)\(input\(\)\)\.split\(\)$/))) return { kind: 'convThenSplit', conv: m[1] as 'int' | 'float' }
  return null
}

/** 去掉行尾注释（字符串里的 # 不算） */
function stripComment(line: string) {
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '#') return line.slice(0, i)
  }
  return line
}

/**
 * 从上往下找 input()，直到说不准为止（缩进里的、一行好几个、推导式里的）。
 * 有 sys.stdin / open( / exec( 的整篇不认：读法和 input() 对不上号
 */
function collectReads(code: string): Read[] | null {
  if (/\bsys\.stdin\b|\bopen\s*\(|\bexec\s*\(|\bfileinput\b/.test(code)) return null
  const reads: Read[] = []
  const lines = code.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const text = stripComment(lines[i]!).replace(/\s+$/, '')
    const count = text.match(/\binput\s*\(/g)?.length ?? 0
    if (!count) continue
    const indent = text.match(/^\s*/)![0]
    if (indent || count > 1 || /\bfor\b|\bwhile\b|;|\blambda\b/.test(text)) break
    const m = text.match(TARGETS)
    const form = m ? rhsForm(m[3]!) : null
    const targets = m ? m[2]!.split(',').map((it) => it.trim()) : []
    reads.push({ line: i + 1, code: text, indent, form: form ? ({ ...form, targets } as ReadForm) : { kind: 'other', targets } })
  }
  return reads
}

/** 例子的输入按行拆开，末尾的空行不算 */
function inputLines(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && !lines[lines.length - 1]!.trim()) lines.pop()
  return lines
}

/** 例子里写着「无」「本题没有输入数据」：题目根本不读输入 */
function isNoInput(text: string) {
  const t = text.trim()
  return !t || /^[（(]?\s*(无|没有|本题无输入|本题没有输入(数据)?|无输入(数据)?|没有输入(数据)?)\s*[)）]?[。.]?$/.test(t)
}

const tokensOf = (line: string) => line.trim().split(/\s+/).filter(Boolean)
const isInt = (s: string) => /^[+-]?\d+$/.test(s)
const isNumber = (s: string) => /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)
const isDecimal = (s: string) => isNumber(s) && !isInt(s)

/** 「2 个数」「3 个词」：全是数就说数 */
function countNote(tokens: string[]) {
  return `${tokens.length} 个${tokens.every(isNumber) ? '数' : '词'}`
}

/** 输入里的文字摆进一句话：太长截掉 */
function quote(text: string, max = 12) {
  const chars = [...text.trim()]
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('')
}

/** 这几段该用什么转换：有小数用 float，全是整数用 int，有文字就不转 */
function convFor(tokens: string[]): 'int' | 'float' | null {
  if (!tokens.length || !tokens.every(isNumber)) return null
  return tokens.every(isInt) ? 'int' : 'float'
}

/** 一行 input() 改好的写法 */
function readLine(targets: string[], conv: 'int' | 'float' | null, count: number) {
  if (targets.length === 1 && count === 1) return conv ? `${targets[0]} = ${conv}(input())` : `${targets[0]} = input()`
  if (targets.length === 1) return conv ? `${targets[0]} = list(map(${conv}, input().split()))` : `${targets[0]} = input().split()`
  return conv ? `${targets.join(', ')} = map(${conv}, input().split())` : `${targets.join(', ')} = input().split()`
}

/** 给多出来的值起名字：a、b、c……跳过代码里已经用过的 */
function freshNames(code: string, taken: string[], count: number) {
  const used = new Set([...(code.match(/[A-Za-z_]\w*/g) ?? []), ...taken])
  const names: string[] = []
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    if (names.length >= count) break
    if (!used.has(ch)) names.push(ch)
  }
  return names.length === count ? names : null
}

/** 变量在代码里被赋值过几次（=、+=、for x in、多个目标里的一个都算） */
function assignCount(code: string, name: string) {
  const re = new RegExp(`(?:^|[\\s,(])${name}\\s*(?:,\\s*${NAME}\\s*)*(?:[-+*/%]?=)(?!=)|\\bfor\\s+(?:${NAME}\\s*,\\s*)*${name}\\b`, 'gm')
  return code.match(re)?.length ?? 0
}

interface Ctx {
  code: string
  codeLines: string[]
  reads: Read[]
  lines: string[]
  source: InputSource
  /** 所有例子的输入（含这一份），按行拆好：改法里用 int 还是 float 要一起看 */
  allLines: string[][]
}

/**
 * 改法里用 int 还是 float：所有例子的第 k 行（第 i 个值）一起看，有一个是小数就用 float。
 * 「算平均分」例子 1 是 90 80 85、例子 2 有 99.5，只看例子 1 给出 int() 就又错在例子 2 上了。
 * 别的例子那一行对不上号（有文字）就只看这一份
 */
function convAt(ctx: Ctx, k: number, i?: number) {
  const pick = (lines: string[]) => {
    const tokens = tokensOf(lines[k] ?? '')
    return i === undefined ? tokens : tokens[i] === undefined ? [] : [tokens[i]!]
  }
  return convFor(ctx.allLines.flatMap(pick)) ?? convFor(pick(ctx.lines))
}

/** 第 k 个 input() 读的是第 k 行输入 */
function row(ctx: Ctx, k: number, extra: Partial<MapRow> = {}): MapRow {
  const read = ctx.reads[k]!
  const text = ctx.lines[k]
  return {
    inputLine: text === undefined ? null : k + 1,
    ...(text === undefined ? { wantLine: k + 1 } : {}),
    tokens: text === undefined ? [] : tokensOf(text),
    codeLine: read.line,
    code: read.code,
    bad: false,
    ...(text === undefined ? { note: '没有了' } : {}),
    ...extra,
  }
}

/** 对照图里摆哪几行：出错那一行前面最多再摆两行，后面接着给的行（比如该读却没读的） */
function rowsAround(ctx: Ctx, k: number, bad: Partial<MapRow>, after: MapRow[] = []) {
  const rows: MapRow[] = []
  for (let j = Math.max(0, k - 2); j < k; j++) rows.push(row(ctx, j))
  rows.push(row(ctx, k, { bad: true, ...bad }))
  return [...rows, ...after]
}

/** 输入里这一行没有 input() 去读（摆在对照图里，代码那边空着） */
function unreadRow(ctx: Ctx, index: number): MapRow {
  return { inputLine: index + 1, tokens: tokensOf(ctx.lines[index]!), codeLine: null, code: '', bad: false, note: '没读' }
}

/**
 * 第 k 个 input() 用「一次读一个」的写法（int(input())、eval(input())，conv 为 null 是 x = input()）
 * 读到了这一行。一行几个数 / 是文字 / 是小数，各说各的
 */
function singleValue(ctx: Ctx, k: number, targets: string[], conv: Conv | null): Omit<InputDiagnosis, 'source'> | null {
  const read = ctx.reads[k]!
  const text = ctx.lines[k]
  if (text === undefined) return null
  const tokens = tokensOf(text)
  const fn = conv === 'eval' ? 'eval()' : `${conv}()`
  if (conv === null && tokens.length < 2) return null
  if (tokens.length >= 2) {
    const want = convAt(ctx, k)
    // 后面紧跟着几个同样一次读一个的 input()，而输入的行数不够它们读：本来就是想一个一个读，并成一行
    const next = ctx.reads.slice(k + 1, k + tokens.length)
    const merge =
      targets.length === 1 &&
      next.length === tokens.length - 1 &&
      next.every((it, j) => it.line === read.line + j + 1 && (it.form.kind === 'conv' || it.form.kind === 'raw') && it.form.targets.length === 1) &&
      ctx.reads.length - (tokens.length - 1) <= ctx.lines.length
    const names = merge
      ? [targets[0]!, ...next.map((it) => it.form.targets[0]!)]
      : tokens.length > 4
        ? targets
        : (() => {
            const more = freshNames(ctx.code, targets, tokens.length - 1)
            return more ? [targets[0]!, ...more] : null
          })()
    const fix: InputFix | null =
      names && targets.length === 1
        ? {
            from: read.line,
            to: merge ? next[next.length - 1]!.line : read.line,
            lines: [read.indent + readLine(names, want, tokens.length > 4 ? tokens.length : names.length)],
          }
        : null
    const after = merge ? next.map((_, j) => row(ctx, k + 1 + j)) : []
    const what = tokens.every(isNumber) ? '数' : '词'
    return {
      title:
        conv === null
          ? `第 ${read.line} 行读到的是「${quote(text)}」，${tokens.length} 个${what}在同一行，一个 input() 就全读进来了`
          : `第 ${read.line} 行读到的是「${quote(text)}」，有 ${tokens.length} 个${what}，${fn} 一次只能转 1 个`,
      detail:
        want === null
          ? '用 split() 按空格拆开，拆出来的还是文字；要拿来计算的那个，再用 int() 转一下。'
          : `一行里有好几个${what}，要先用 split() 按空格拆开，再一个一个转成数字。`,
      rows: rowsAround(ctx, k, { note: countNote(tokens) }, after),
      fix,
      mascot: { situation: 'input.manyOnLine', vars: { line: read.line, n: tokens.length } },
    }
  }
  if (tokens.length !== 1) return null
  const token = tokens[0]!
  if (!isNumber(token)) {
    if (k === 0 && isNoInput(ctx.lines.join('\n'))) return noInput(ctx)
    // eval 拿到一个词：当成变量名去找了，报的是 NameError，到不了这里
    return {
      title: `第 ${read.line} 行读到的是文字「${quote(token)}」，不是数，不用 ${fn}`,
      detail: 'input() 读进来本来就是文字，直接用就行；只有要拿来计算的数才需要 int() 转换。',
      rows: rowsAround(ctx, k, { note: '是文字' }),
      fix: targets.length === 1 ? { from: read.line, to: read.line, lines: [`${read.indent}${targets[0]} = input()`] } : null,
      mascot: { situation: 'input.isText', vars: { line: read.line, text: quote(token, 6) } },
    }
  }
  if (conv === 'int' && isDecimal(token)) {
    return {
      title: `第 ${read.line} 行读到的是小数「${quote(token)}」，int() 转不了小数，要用 float()`,
      rows: rowsAround(ctx, k, { note: '是小数' }),
      fix: targets.length === 1 ? { from: read.line, to: read.line, lines: [`${read.indent}${targets[0]} = float(input())`] } : null,
      mascot: { situation: 'input.decimal', vars: { line: read.line } },
    }
  }
  return null
}

function noInput(ctx: Ctx): Omit<InputDiagnosis, 'source'> {
  // 不点名是哪一个 input() 读不到：有的题判题时其实有一行（例子上那句「本题没有输入数据」），
  // 第一个 input() 读得到，第二个才出错。说「不用 input()」，把代码里的都标出来
  const rows = ctx.reads.slice(0, 3).map((read) => ({ inputLine: null, tokens: [], codeLine: read.line, code: read.code, bad: true }) satisfies MapRow)
  return {
    title: ctx.reads.length > 1 ? `这道题没有输入，代码里的 ${ctx.reads.length} 个 input() 都不用写` : '这道题没有输入，不用写 input()',
    detail: '题目的「输入」写着没有输入：程序要用的内容直接写在代码里，不用 input() 去读。',
    rows,
    fix: null,
    mascot: { situation: 'input.noInput', vars: {} },
  }
}

/** a, b, c = input().split() 这一行拆出来的个数和变量个数对不上 */
function unpackCount(ctx: Ctx, k: number, targets: string[], conv: Conv | null): Omit<InputDiagnosis, 'source'> | null {
  const read = ctx.reads[k]!
  const text = ctx.lines[k]
  if (text === undefined) return null
  const tokens = tokensOf(text)
  const n = targets.length
  const m = tokens.length
  if (m === n || !m) return null
  const what = tokens.every(isNumber) ? '数' : '词'
  if (m < n) {
    // 剩下的在下面几行：a, b, c, d 拆成每行一句（下面那几行这时没人读）
    const fixLines: string[] = []
    const later: MapRow[] = []
    let used = 0
    let at = k
    // 下面那几行得没有别的 input() 在读，不然拆过去就和它们抢了
    while (used < n && at < ctx.lines.length && (at === k || at >= ctx.reads.length)) {
      const t = tokensOf(ctx.lines[at]!)
      if (!t.length || used + t.length > n) break
      const c = conv === 'eval' ? 'int' : conv
      fixLines.push(read.indent + readLine(targets.slice(used, used + t.length), c ?? null, t.length))
      if (at !== k) later.push(unreadRow(ctx, at))
      used += t.length
      at++
    }
    const fits = used === n && at > k + 1
    return {
      title: `第 ${read.line} 行读到的「${quote(text)}」只有 ${m} 个${what}，等号左边却写了 ${n} 个变量`,
      detail: fits ? '一个 input() 只读一行。剩下的在下一行，要再用一个 input() 去读。' : '对照题目的输入格式，看看这一行到底有几个，左边就写几个变量。',
      rows: rowsAround(ctx, k, { note: countNote(tokens) }, fits ? later : []),
      fix: fits ? { from: read.line, to: read.line, lines: fixLines } : null,
      mascot: { situation: 'input.count', vars: { line: read.line, n: m, m: n } },
    }
  }
  const more = m <= 4 ? freshNames(ctx.code, targets, m - n) : null
  return {
    title: `第 ${read.line} 行读到的「${quote(text)}」有 ${m} 个${what}，等号左边只写了 ${n} 个变量`,
    detail: '拆出来几个，左边就要写几个变量，一个都不能少。',
    rows: rowsAround(ctx, k, { note: countNote(tokens) }),
    fix: more ? { from: read.line, to: read.line, lines: [read.indent + readLine([...targets, ...more], conv === 'eval' ? 'int' : conv, m)] } : null,
    mascot: { situation: 'input.count', vars: { line: read.line, n: m, m: n } },
  }
}

/** 一行几个值，读进来没 split() 就拆给几个变量（拆的是一个个字） */
function needSplit(ctx: Ctx, k: number, targets: string[], conv: Conv | null): Omit<InputDiagnosis, 'source'> | null {
  const read = ctx.reads[k]!
  const text = ctx.lines[k]
  if (text === undefined) return null
  const tokens = tokensOf(text)
  if (tokens.length < 2) return null
  const want = conv === 'eval' ? 'int' : (conv ?? null)
  return {
    title: `第 ${read.line} 行读到的「${quote(text)}」是一整行，要先用 split() 按空格拆开，才能分给 ${targets.length} 个变量`,
    detail: 'input() 读进来的是一整行文字，不拆开的话，会被一个字一个字地拆给左边的变量。',
    rows: rowsAround(ctx, k, { note: countNote(tokens) }),
    fix: tokens.length === targets.length ? { from: read.line, to: read.line, lines: [read.indent + readLine(targets, want, tokens.length)] } : null,
    mascot: { situation: 'input.needSplit', vars: { line: read.line } },
  }
}

/** input() 用多了：输入读完了还在读 */
function tooMany(ctx: Ctx, k: number): Omit<InputDiagnosis, 'source'> | null {
  // 例子写着「无」：那个「无」只是题面上的说法，判题时的输入是空的
  if (isNoInput(ctx.lines.join('\n'))) return noInput(ctx)
  if (k < ctx.lines.length) return null
  // 前面有个一次读一个的 input() 读到了好几个数：本来是一行几个数，该一次读进来再拆
  for (let j = 0; j < k; j++) {
    const form = ctx.reads[j]!.form
    if ((form.kind === 'raw' || form.kind === 'conv') && form.targets.length === 1 && tokensOf(ctx.lines[j] ?? '').length >= 2) {
      const diag = singleValue(ctx, j, form.targets, form.kind === 'conv' ? form.conv : null)
      if (diag) return diag
    }
  }
  const read = ctx.reads[k]!
  const rows: MapRow[] = []
  for (let j = Math.max(0, ctx.lines.length - 3); j < k; j++) rows.push(row(ctx, j))
  rows.push(row(ctx, k, { bad: true }))
  return {
    title: `输入只有 ${ctx.lines.length} 行，第 ${read.line} 行的 input() 已经没有可读的了`,
    detail: '一个 input() 读一行：input() 写了几个，输入就得有几行。对照题目的输入格式，看看哪个 input() 是多写的。',
    rows,
    fix: null,
    mascot: { situation: 'input.tooMany', vars: { line: read.line, n: ctx.lines.length } },
  }
}

/**
 * 这一行有没有拿 name 直接去用：套在 int(name)、str(name)、len(name) 里的不算（那是转换过了），
 * name.split()、name[0] 也不算（那是当文字用）。字符串里的不看
 */
function usesBare(line: string, name: string) {
  const s = line.replace(/(["'])(?:\\.|(?!\1).)*\1/g, '""').replace(new RegExp(`\\b(?:int|float|eval|str|len|type)\\(\\s*${name}\\s*\\)`, 'g'), '0')
  return new RegExp(`\\b${name}\\b(?!\\s*[.\\[(])`).test(s)
}

/**
 * 类型错误（文字拿去算、比大小、放进 range()）：出错那一行直接用了 input() 读进来、没转换过的变量，
 * 例子里它是个数。只认整篇只赋值过一次的变量，免得后面 x = int(x) 过了还算它的。
 * 连着几行都是这样（a、b、c 三个 input() 都没转）就一起改；一行拆出来的几个只有一部分拿去算的
 * （n, a = input().split()，a 是要重复打印的文字），只转拿去算的那几个
 */
function notConverted(ctx: Ctx, errorLine: number): Omit<InputDiagnosis, 'source'> | null {
  const line = stripComment(ctx.codeLines[errorLine - 1] ?? '')
  const hitsOf = (k: number) => {
    const read = ctx.reads[k]!
    const form = read.form
    if (k >= ctx.lines.length || read.line > errorLine) return null
    if (form.kind !== 'raw' && !(form.kind === 'split' && form.conv === null && !form.list)) return null
    const tokens = tokensOf(ctx.lines[k]!)
    if (tokens.length !== form.targets.length) return null
    const names = form.targets.filter((name, i) => isNumber(tokens[i]!) && usesBare(line, name) && assignCount(ctx.code, name) === 1)
    return names.length ? { read, tokens, names } : null
  }
  const first = ctx.reads.findIndex((_, k) => hitsOf(k))
  if (first < 0) return null
  const block = [hitsOf(first)!]
  for (let k = first + 1; k < ctx.reads.length; k++) {
    const hit = hitsOf(k)
    if (!hit || hit.read.line !== block[block.length - 1]!.read.line + 1) break
    block.push(hit)
  }
  // 连着几行一起改的时候口径要一致：有一个要 float（别的例子里是小数），就都用 float
  const convs = block.map(({ read, names }) => {
    const k = ctx.reads.indexOf(read)
    return names.length === read.form.targets.length ? convAt(ctx, k) : names.map((name) => convAt(ctx, k, read.form.targets.indexOf(name)))
  })
  const anyFloat = convs.flat().includes('float')
  const unify = (conv: 'int' | 'float' | null) => (anyFloat && conv ? 'float' : conv)
  const lines = block.flatMap(({ read, tokens, names }, i) => {
    const targets = read.form.targets
    const conv = convs[i]!
    if (!Array.isArray(conv)) return [read.indent + readLine(targets, unify(conv), tokens.length)]
    return [read.code, ...names.map((name, j) => `${read.indent}${name} = ${unify(conv[j]!)}(${name})`)]
  })
  const names = block.flatMap((it) => it.names)
  const values = block.flatMap(({ read, tokens, names }) => names.map((name) => tokens[read.form.targets.indexOf(name)]!))
  const from = block[0]!.read.line
  const to = block[block.length - 1]!.read.line
  const rows: MapRow[] = []
  for (let j = Math.max(0, first - 2); j < first + block.length; j++) rows.push(row(ctx, j, j >= first ? { bad: true, note: '读进来是文字' } : {}))
  return {
    title:
      names.length === 1
        ? `第 ${from} 行读进来的 ${names[0]} 是文字「${quote(values[0]!)}」，第 ${errorLine} 行拿它来算就出错了`
        : `第 ${from === to ? from : `${from}～${to}`} 行读进来的 ${names.join('、')} 都是文字，第 ${errorLine} 行拿它们来算就出错了`,
    detail: 'input() 读进来的都是文字，哪怕看起来是个数。要计算、比大小，读的时候就转成数字。',
    rows,
    fix: { from, to, lines },
    mascot: { situation: 'input.notConverted', vars: { line: from, name: names.join('、') } },
  }
}

/** int(x) 这一行没有 input()：x 是前面 x = input() 读进来的，就当成那一行在转换 */
function convertedLater(ctx: Ctx, errorLine: number, conv: Conv): Omit<InputDiagnosis, 'source'> | null {
  const line = stripComment(ctx.codeLines[errorLine - 1] ?? '')
  for (const m of line.matchAll(new RegExp(`\\b(?:int|float|eval)\\(\\s*(${NAME})\\s*\\)`, 'g'))) {
    const name = m[1]!
    const k = ctx.reads.findIndex((it) => it.line < errorLine && it.form.kind === 'raw' && it.form.targets.length === 1 && it.form.targets[0] === name)
    if (k < 0 || assignCount(ctx.code, name) !== 1) continue
    const text = ctx.lines[k]
    if (text === undefined) continue
    const tokens = tokensOf(text)
    if (tokens.length === 1 && isNumber(tokens[0]!) && !(conv === 'int' && isDecimal(tokens[0]!))) continue
    const read = ctx.reads[k]!
    const diag = singleValue(ctx, k, [name], conv)
    // 改法是改 int(x) 那一行附近的读法，这里不替学生拼：只摆对照图和原因
    return (
      diag && { ...diag, title: diag.title.replace(`第 ${read.line} 行读到的`, `第 ${errorLine} 行要转换的 ${name}，是第 ${read.line} 行读到的`), fix: null }
    )
  }
  return null
}

function diagnoseOne(info: RuntimeErrorInfo, ctx: Ctx): Omit<InputDiagnosis, 'source'> | null {
  const errorLine = info.line
  if (!errorLine) return null
  const k = ctx.reads.findIndex((it) => it.line === errorLine)
  const read = k >= 0 ? ctx.reads[k]! : null
  const form = read?.form
  switch (info.kind ?? info.type) {
    case 'EOFError':
      return k >= 0 ? tooMany(ctx, k) : null
    case 'int-parse':
    case 'float-parse':
    case 'eval-syntax': {
      const conv: Conv = info.kind === 'float-parse' ? 'float' : info.kind === 'eval-syntax' ? 'eval' : 'int'
      if (!form) return convertedLater(ctx, errorLine, conv)
      if (k === 0 && isNoInput(ctx.lines.join('\n'))) return noInput(ctx)
      if (form.kind === 'conv') return singleValue(ctx, k, form.targets, form.conv)
      if (form.kind === 'split' && form.conv) {
        // map(int, ...) 拆出来的里面有文字、小数
        const tokens = tokensOf(ctx.lines[k] ?? '')
        const want = convFor(tokens)
        if (!tokens.length || want === form.conv) return null
        return {
          title:
            want === 'float'
              ? `第 ${read!.line} 行读到的「${quote(ctx.lines[k]!)}」里有小数，int() 转不了小数，要用 float()`
              : `第 ${read!.line} 行读到的「${quote(ctx.lines[k]!)}」里有文字，文字不能转成数`,
          detail: want === null ? '拆开以后只把是数的那几个转换，文字的直接用。' : undefined,
          rows: rowsAround(ctx, k, { note: want === 'float' ? '有小数' : '有文字' }),
          fix: want ? { from: read!.line, to: read!.line, lines: [read!.indent + readLine(form.targets, want, tokens.length)] } : null,
          mascot:
            want === 'float'
              ? { situation: 'input.decimal', vars: { line: read!.line } }
              : {
                  situation: 'input.isText',
                  vars: {
                    line: read!.line,
                    text: quote(
                      tokens.find((t) => !isNumber(t))!,
                      6,
                    ),
                  },
                },
        }
      }
      return null
    }
    case 'unpack':
      if (!form) return null
      if (form.kind === 'split' && !form.list) return unpackCount(ctx, k, form.targets, form.conv)
      if (form.kind === 'raw' && form.targets.length >= 2) return needSplit(ctx, k, form.targets, null)
      return null
    case 'unpack-number':
      return form?.kind === 'conv' && form.targets.length >= 2 ? needSplit(ctx, k, form.targets, form.conv) : null
    case 'convert-arg':
    case 'number-attr': {
      if (!form || (form.kind !== 'convSplit' && form.kind !== 'convThenSplit')) return null
      const tokens = tokensOf(ctx.lines[k] ?? '')
      if (!tokens.length) return null
      const want = convAt(ctx, k) ?? form.conv
      if (form.targets.length > 1 && form.targets.length !== tokens.length) return null
      return {
        title:
          form.kind === 'convSplit'
            ? `第 ${read!.line} 行：split() 拆出来的是一组值，${form.conv}() 一次只能转 1 个`
            : `第 ${read!.line} 行：要先用 split() 拆开、再转成数字，顺序反了`,
        detail: tokens.length > 1 ? '用 map() 把拆出来的每一个都转换一遍。' : '这一行只有一个数，不用 split()。',
        rows: rowsAround(ctx, k, { note: countNote(tokens) }),
        fix: { from: read!.line, to: read!.line, lines: [read!.indent + readLine(form.targets, want, tokens.length)] },
        mascot: { situation: 'input.manyOnLine', vars: { line: read!.line, n: tokens.length } },
      }
    }
    case 'operand':
    case 'str-concat':
    case 'compare':
    case 'not-int':
    case 'str-mod':
    case 'seq-mul':
    case 'index-type':
      return notConverted(ctx, errorLine)
  }
  return null
}

/**
 * 拿这几份输入挨个对，第一份对得出毛病的就用它。提交判错的是哪个测试点不知道（也不能说），
 * 拿题目的例子来对：输入格式和例子一样，例子上对得出来的毛病就是真毛病。
 */
export function diagnoseInput(info: RuntimeErrorInfo, code: string, sources: InputSource[]): InputDiagnosis | null {
  if (!info.type) return null
  const reads = collectReads(code)
  if (!reads?.length) return null
  const codeLines = code.split('\n')
  const allLines = sources.map((it) => inputLines(it.text))
  for (const [index, source] of sources.entries()) {
    const diag = diagnoseOne(info, { code, codeLines, reads, lines: allLines[index]!, source, allLines })
    if (diag) return { ...diag, source }
  }
  return null
}

/** 把改法套到代码上（「照这样改」） */
export function applyInputFix(code: string, fix: InputFix) {
  const lines = code.split('\n')
  return [...lines.slice(0, fix.from - 1), ...fix.lines, ...lines.slice(fix.to)].join('\n')
}

/** 题目的例子当输入来源：提交判错的测试点不能给学生看，例子能 */
export function sampleSources(samples: readonly { input: string }[]): InputSource[] {
  return samples.map((sample, index) => ({ label: samples.length > 1 ? `例子 ${index + 1} 的输入` : '例子的输入', text: sample.input }))
}
