/**
 * 排序题的判分：学生排的顺序和原文不一样，但程序跑出来的结果一定一样，也算对。
 *
 * 比如「temperature = 32.0」和「humidity = 75」谁先谁后都行，原来只认原文那一种，
 * 学生排对了程序却被判错。
 *
 * 判法是**保守的静态分析**，宁可漏放、不能错放：
 * - 缩进结构必须和原文一样（哪几行在哪个 if / for 里面不能变）；
 * - 同一层里，只有互不相干的两块才允许换位置：一块改的变量另一块不能读也不能改，
 *   两块都有输入输出（print / input / printf / scanf …）的先后不能变；
 * - 原地改（`x.append()`、`x[0] = …`、`scanf` 读进数组）算改了所有可能和它是同一个东西的
 *   变量：程序里只要有一行同时出现两个名字（`y = x`、`for v in xs`），就当它们可能是同一个；
 * - 拿不准的一律当「墙」，谁也不能越过它：break / return 这类跳转、不认识的函数调用、
 *   不认识的方法、def / import、C 的函数头和 #include；
 * - 存进变量的一次性迭代器（`m = map(…)`、生成器表达式）读一次就用掉了，读它也算改它；
 * - 结构体、类里面的行一行都不许挪（字段先后本身有意义）。
 *
 * 一块 = 一行连同它缩进在下面的所有行；if 后面的 elif / else、C 里以 `{` `}` 开头的行
 * 并进前一块，跟着一起走。
 *
 * 改这里之后，拿线上全部排序题把「判成对的每一种顺序」都真跑一遍，输出必须和原文一样。
 */

type Lang = 'python' | 'c'

/** 空格隔开的一串词 */
function words(list: string) {
  return new Set(list.split(/\s+/))
}

const PY_KEYWORDS = words(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case',
)
/** 出现就当「墙」的 Python 关键字 */
const PY_BARRIER = words('assert async await break class continue def except finally from global import lambda nonlocal raise return try with yield')

const C_KEYWORDS = words(
  'int float double char long short unsigned signed void const static if else for while do switch case default break continue return goto sizeof struct typedef enum union bool true false NULL auto register volatile extern',
)
const C_BARRIER = words('break continue return goto case default struct typedef enum union extern')

/** 不改任何东西、也不输入输出的函数 */
const PURE_CALLS = words(
  'len max min sum int float str bool abs round type list tuple set dict sorted isinstance ord chr any all pow divmod hex bin oct sqrt fabs strlen strcmp toupper tolower isdigit isalpha isupper islower',
)
/** 生成一次性迭代器的函数：用在 for 头上没事，存进变量后再用两次结果就不一样了 */
const ITER_CALLS = words('range enumerate zip map filter reversed iter')
/** 输入输出：彼此之间先后不能变 */
const IO_CALLS = words('print input printf scanf puts putchar getchar gets fgets fputs fprintf')
/** C 里往参数里读东西的：不带 & 也会改参数（`scanf("%s", name)`） */
const C_READ_INTO = words('scanf gets fgets sscanf')
const IO_NAMES = words('cout cin')
/** 只读的方法（字符串、字典的查询类） */
const READ_METHODS = words(
  'upper lower strip lstrip rstrip split replace startswith endswith get keys values items count find index format join title capitalize isdigit isalpha isupper islower copy union intersection difference issubset issuperset',
)
/** 原地改调用者的方法 */
const WRITE_METHODS = words('append insert remove pop add discard clear update sort reverse extend setdefault')

interface LineEffect {
  reads: Set<string>
  /** 换了名字指向的东西（`x = 1`） */
  writes: Set<string>
  /** 原地改了名字指向的东西（`x.append(1)`、`x[0] = 1`），和它可能是同一个东西的变量都算被改 */
  mutates: Set<string>
  io: boolean
  barrier: boolean
}

type Effect = Pick<LineEffect, 'reads' | 'writes' | 'io' | 'barrier'>

interface Node {
  text: string
  indent: number
  children: Node[]
}

/** 一块：一个或几个同层的行（if + elif + else 这种），各自带着缩进在下面的行 */
type Unit = Node[]

interface Context {
  lang: Lang
  /** 某个变量可能和哪些变量是同一个东西（含自己） */
  aliases: (name: string) => Set<string>
  /** 存着一次性迭代器的变量：读一次就用掉了，读它也算改它 */
  iterators: Set<string>
}

function indentOf(line: string) {
  let n = 0
  for (const ch of line) {
    if (ch === ' ') n += 1
    else if (ch === '\t') n += 4
    else break
  }
  return n
}

/** 去掉注释和字符串字面量；字符串里 `{…}` 的内容留下（f-string 里读了变量），多算读不会错放 */
function stripLiterals(line: string, lang: Lang) {
  let out = ''
  let i = 0
  while (i < line.length) {
    const ch = line[i]!
    if ((lang === 'python' && ch === '#') || (lang === 'c' && ch === '/' && line[i + 1] === '/')) break
    if (ch === '"' || ch === "'") {
      let j = i + 1
      let inner = ''
      while (j < line.length && line[j] !== ch) {
        if (line[j] === '\\') j++
        else inner += line[j]
        j++
      }
      for (const m of inner.matchAll(/\{([^{}]*)\}/g)) out += ` ${m[1]} `
      out += ' "" '
      i = j + 1
      continue
    }
    out += ch
    i++
  }
  return out
}

/** 括号外的第一个赋值号（`=`、`+=` 这类，不算 `==` `<=` `>=` `!=`）的位置 */
function assignAt(code: string) {
  let depth = 0
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!
    if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    else if (ch === '=' && depth === 0) {
      const prev = code[i - 1] ?? ''
      const next = code[i + 1] ?? ''
      if (next === '=' || '=<>!'.includes(prev)) {
        if (next === '=') i++
        continue
      }
      return i
    }
  }
  return -1
}

const IDENT = /[A-Za-z_\p{Script=Han}][\w\p{Script=Han}]*/gu

function lineEffect(line: string, lang: Lang): LineEffect {
  const keywords = lang === 'python' ? PY_KEYWORDS : C_KEYWORDS
  const barrierWords = lang === 'python' ? PY_BARRIER : C_BARRIER
  const effect: LineEffect = { reads: new Set(), writes: new Set(), mutates: new Set(), io: false, barrier: false }
  const code = stripLiterals(line, lang).trim()
  if (!code) return effect
  if (lang === 'c' && code.startsWith('#')) return { ...effect, barrier: true }

  const names = (s: string) => [...s.matchAll(IDENT)].map((m) => m[0]).filter((name) => !keywords.has(name))
  const all = names(code)
  const isForHeader = /^for\b/.test(code)

  for (const m of code.matchAll(IDENT)) {
    const name = m[0]
    if (barrierWords.has(name)) effect.barrier = true
    if (IO_NAMES.has(name)) effect.io = true
    if (keywords.has(name)) continue
    effect.reads.add(name)
    if (!/^\s*\(/.test(code.slice(m.index + name.length))) continue
    // 后面跟着括号：是在调用
    if (/\.\s*$/.test(code.slice(0, m.index))) {
      // 方法：原地改的，这一行出现的名字都当被改（`a.b.append(c)` 改的是 a），多算不会错放
      if (WRITE_METHODS.has(name)) all.forEach((n) => effect.mutates.add(n))
      else if (!READ_METHODS.has(name)) effect.barrier = true
    } else if (IO_CALLS.has(name)) {
      effect.io = true
      if (lang === 'c' && C_READ_INTO.has(name)) all.forEach((n) => effect.mutates.add(n))
    } else if (ITER_CALLS.has(name)) {
      if (!isForHeader) effect.barrier = true
    } else if (!PURE_CALLS.has(name)) effect.barrier = true
  }

  // 赋值号左边：只是几个名字（`a, b = …`、`int x = …`）是换指向；带 [ ] . * 的是原地改；
  // `+=` 对列表也是原地改，一并算上
  const at = assignAt(code)
  if (at >= 0) {
    // `a = b = 1` 这种连等，最后一个 = 之前的都是被赋值的
    let left = code.slice(0, at)
    let right = code.slice(at + 1)
    for (let next = assignAt(right); next >= 0; next = assignAt(right)) {
      left += ' ' + right.slice(0, next)
      right = right.slice(next + 1)
    }
    const inPlace = /[[\].*]/.test(left) || /[-+*/%&|^<>]$/.test(left.trimEnd())
    for (const name of names(left)) {
      effect.writes.add(name)
      if (inPlace) effect.mutates.add(name)
    }
  }
  const loop = lang === 'python' ? code.match(/^for\s+(.+?)\s+in\s/) : code.match(/^for\s*\((.*)\)/)
  if (loop) for (const name of names(loop[1]!)) effect.writes.add(name)
  for (const m of code.matchAll(/([A-Za-z_]\w*)\s*(\+\+|--)|(\+\+|--)\s*([A-Za-z_]\w*)/g)) effect.writes.add(m[1] ?? m[4]!)
  for (const m of code.matchAll(/&\s*([A-Za-z_]\w*)/g)) {
    // `a && b` 不是取地址
    if (code[m.index - 1] !== '&') effect.mutates.add(m[1]!)
  }
  for (const m of code.matchAll(/([A-Za-z_\p{Script=Han}][\w\p{Script=Han}]*)\s*:=/gu)) effect.writes.add(m[1]!)
  if (lang === 'python' && /^del\s/.test(code)) all.forEach((n) => effect.mutates.add(n))
  // match 的 case 可能把值绑到名字上，当成写
  if (lang === 'python' && /^case\s/.test(code)) for (const name of names(code.slice(4))) effect.writes.add(name)
  return effect
}

/** 程序里同一行出现过的名字连成一片：一片里的变量可能指着同一个列表 / 字典 / 数组 */
function aliasGroups(lines: string[], lang: Lang): Context['aliases'] {
  const parent = new Map<string, string>()
  const find = (x: string): string => {
    const p = parent.get(x) ?? x
    if (p === x) return x
    const root = find(p)
    parent.set(x, root)
    return root
  }
  for (const line of lines) {
    const e = lineEffect(line, lang)
    if (!e.writes.size && !e.mutates.size) continue
    const names = [...e.reads, ...e.writes, ...e.mutates]
    for (const name of names) parent.set(find(name), find(names[0]!))
  }
  return (name) => {
    const root = find(name)
    const group = new Set([name])
    for (const key of parent.keys()) if (find(key) === root) group.add(key)
    return group
  }
}

/** 存着一次性迭代器的变量：`m = map(…)`、`g = (x for x in xs)` 这类，for 头上的不算 */
function iteratorNames(lines: string[], lang: Lang) {
  const found = new Set<string>()
  if (lang !== 'python') return found
  for (const line of lines) {
    const code = stripLiterals(line, lang).trim()
    if (/^for\b/.test(code)) continue
    const makesIterator =
      [...code.matchAll(IDENT)].some((m) => ITER_CALLS.has(m[0]) && /^\s*\(/.test(code.slice(m.index + m[0].length))) || /\bfor\b/.test(code)
    if (makesIterator) lineEffect(line, lang).writes.forEach((name) => found.add(name))
  }
  return found
}

/** 按缩进搭成树；缩进对不上（退格退到半路）返回 null */
function buildTree(lines: string[]): Node[] | null {
  const root: Node = { text: '', indent: -1, children: [] }
  const stack: Node[] = [root]
  for (const raw of lines) {
    if (!raw.trim()) continue
    const node: Node = { text: raw.trimEnd(), indent: indentOf(raw), children: [] }
    while (stack.length > 1 && stack[stack.length - 1]!.indent >= node.indent) stack.pop()
    const siblings = stack[stack.length - 1]!.children
    if (siblings.length && siblings[0]!.indent !== node.indent) return null
    siblings.push(node)
    stack.push(node)
  }
  return root.children
}

function continuesPrevious(node: Node, lang: Lang) {
  const t = node.text.trim()
  if (lang === 'python') return /^(elif|else|except|finally)\b/.test(t)
  return t.startsWith('{') || t.startsWith('}') || /^else\b/.test(t)
}

function toUnits(nodes: Node[], lang: Lang): Unit[] {
  const units: Unit[] = []
  for (const node of nodes) {
    const last = units[units.length - 1]
    if (last && continuesPrevious(node, lang)) last.push(node)
    else units.push([node])
  }
  return units
}

function unitEffect(unit: Unit, ctx: Context): Effect {
  const total: Effect = { reads: new Set(), writes: new Set(), io: false, barrier: false }
  const walk = (node: Node) => {
    const e = lineEffect(node.text, ctx.lang)
    e.reads.forEach((name) => total.reads.add(name))
    e.writes.forEach((name) => total.writes.add(name))
    e.mutates.forEach((name) => ctx.aliases(name).forEach((alias) => total.writes.add(alias)))
    e.reads.forEach((name) => {
      if (ctx.iterators.has(name)) ctx.aliases(name).forEach((alias) => total.writes.add(alias))
    })
    total.io ||= e.io
    total.barrier ||= e.barrier
    node.children.forEach(walk)
  }
  unit.forEach(walk)
  return total
}

function conflicts(a: Effect, b: Effect) {
  if (a.barrier || b.barrier) return true
  if (a.io && b.io) return true
  for (const name of a.writes) if (b.reads.has(name) || b.writes.has(name)) return true
  for (const name of b.writes) if (a.reads.has(name)) return true
  return false
}

/** 一模一样，一行都不许挪 */
function identical(a: Node[], b: Node[]): boolean {
  return a.length === b.length && a.every((node, i) => node.text === b[i]!.text && identical(node.children, b[i]!.children))
}

/** 结构体、类里字段的先后本身有意义（C 按位置初始化 `{101, 26.5}`），里面一行都不许挪 */
function isDeclaration(unit: Unit) {
  return /^\s*(typedef|struct|union|enum|class)\b/.test(unit[0]!.text) && !unit[0]!.text.includes('=')
}

function sameUnit(a: Unit, b: Unit, ctx: Context): boolean {
  if (a.length !== b.length) return false
  if (isDeclaration(a)) return identical(a, b)
  return a.every((node, i) => node.text === b[i]!.text && sameBlock(node.children, b[i]!.children, ctx))
}

/** 同一层的两串行是否等价：同样的几块，只在互不相干的块之间换了位置 */
function sameBlock(reference: Node[], answer: Node[], ctx: Context): boolean {
  const refUnits = toUnits(reference, ctx.lang)
  const ansUnits = toUnits(answer, ctx.lang)
  if (refUnits.length !== ansUnits.length) return false
  // 原文第 i 块被学生排到了第几块；一模一样的重复块按先后对上
  const used = refUnits.map(() => false)
  const posOfRef: number[] = []
  for (let k = 0; k < ansUnits.length; k++) {
    const i = refUnits.findIndex((unit, idx) => !used[idx] && sameUnit(unit, ansUnits[k]!, ctx))
    if (i < 0) return false
    used[i] = true
    posOfRef[i] = k
  }
  const effects = refUnits.map((unit) => unitEffect(unit, ctx))
  for (let i = 0; i < refUnits.length; i++) {
    for (let j = i + 1; j < refUnits.length; j++) {
      if (posOfRef[i]! > posOfRef[j]! && conflicts(effects[i]!, effects[j]!)) return false
    }
  }
  return true
}

/** 学生排的 `answer` 和原文 `reference` 跑出来的结果是否一定一样 */
export function sameEffect(reference: string[], answer: string[], lang: string | undefined): boolean {
  if (reference.length === answer.length && reference.every((line, i) => line === answer[i])) return true
  const language: Lang = lang === 'c' ? 'c' : 'python'
  const refTree = buildTree(reference)
  const ansTree = buildTree(answer)
  if (!refTree || !ansTree) return false
  return sameBlock(refTree, ansTree, {
    lang: language,
    aliases: aliasGroups(reference, language),
    iterators: iteratorNames(reference, language),
  })
}
