/**
 * 课件上传时的处理：判定编码 → 降级 CSS → 兼容检测 → 引用检查，再把原文件和放映用文件存到磁盘。
 * 设计见 docs/specs/2026-12-18-courseware-design.md 第 5 节（5.1 引用检查、5.3 降级与检测）。
 *
 * **和来源无关**：OpenMAIC 导出的、AI 写的、网上找来的、老师自己写的都走这一条路，别在这里写针对某一种来源的分支。
 * 所有检查都只提示、不拦截：有问题的课件照样入库、照样能放。
 *
 * 只看最外层文档：`<style>`、元素上的 `style="…"`、内联 `<script>`。藏在 JS 字符串或 JSON 里的 HTML 和 CSS
 * （例如 OpenMAIC 的互动场景）既不降级也不检测，这是设计 5.3 里写明的已知盲区。
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { CoursewareCompat, CoursewareDownlevel, CoursewareIssue, CoursewareRefs } from '@oj2/contract'
import { parse as parseJs, type Options as AcornOptions } from 'acorn'

import { config } from '../config'
import { lightningCss, type LightningCss } from '../vendor/lightningcss'

/** 降级的目标浏览器：机房最老的那档（根 CLAUDE.md「前端基线是 Chrome 105」） */
const TARGET_CHROME = 105
const TARGETS = { chrome: TARGET_CHROME << 16 }

/**
 * 内联脚本超过这么大就不解析，记一笔 skippedScripts。OpenMAIC 导出里真正的 JS 是一段 1.1MB，解析约 0.3 秒（2026-12-20 实测）；
 * 几十 MB 的那几段都是 JSON / 数据块，按 type 本来就跳过
 */
const MAX_SCRIPT_CHARS = 8 * 1024 * 1024

// ---------------------------------------------------------------- 编码（设计第 5 节）

/**
 * 能按 UTF-8 严格解码就是 utf-8；不能的话取网页 `<meta>` 声明的编码，没声明（或声明了认不出的）就当 gb18030
 * （GBK、GB2312 的超集）。放映时 Blob 的 type 带上它，不写死 UTF-8：网上找来的中文网页可能是 GBK。
 */
export function detectEncoding(bytes: Uint8Array): string {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return 'utf-8'
  } catch {
    // 不是 UTF-8，往下看声明
  }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const declared = /<meta\b[^>]*?charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(head)?.[1]
  if (declared) {
    try {
      const encoding = new TextDecoder(declared).encoding
      // 声明是 UTF-8、内容却不是：多半是 GBK 的网页抄了个错的 meta
      if (encoding !== 'utf-8') return encoding
    } catch {
      // 认不出的编码名，当没声明
    }
  }
  return 'gb18030'
}

// ---------------------------------------------------------------- 扫一遍最外层文档

/**
 * 一次正则扫完最外层文档，依次碰到：注释（原样跳过）、`<script>…</script>`、`<style>…</style>`、
 * `<title>`，以及别的开始标签（看它的 `style` 属性和资源地址）。`<script>` 的正文整个吞掉，
 * 所以 JS 字符串里写的 `<style>`、`src="…"` 都不会被当成文档的一部分（设计 5.1：先把内联脚本的正文剥掉再查）。
 *
 * `[^>]*` 遇到属性值里带 `>` 的标签会切错，网页里很少见，接受。
 */
const TOKEN =
  /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>|<style\b([^>]*)>([\s\S]*?)<\/style\s*>|<title\b[^>]*>([\s\S]*?)<\/title\s*>|<[a-zA-Z][\w:-]*(?:\s[^>]*)?>/gi

/** 当 JS 解析的 `<script type>`。不写 type 也是 JS；JSON、模板、数据块这类跳过 */
const JS_TYPES = new Set([
  '',
  'module',
  'text/javascript',
  'application/javascript',
  'text/ecmascript',
  'application/ecmascript',
  'application/x-javascript',
  'text/x-javascript',
  'text/jscript',
  'text/livescript',
])

const ATTR_VALUE = (name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')

function attr(attrs: string, name: string) {
  const m = ATTR_VALUE(name).exec(attrs)
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : all
    }
    return ENTITIES[body.toLowerCase()] ?? all
  })
}

// ---------------------------------------------------------------- 降级（设计 5.3）

/** `dvh` / `svh` / `lvh` 及其 w / min / max / i / b 变体 */
const NEW_VIEWPORT_UNIT = /^[dsl](v(?:h|w|min|max|i|b))$/

/**
 * 新视口单位直接换成 `vh` 这一族。lightningcss 不给它们加降级；而「前面补一条 vh 写法的同名声明」这招
 * 对带 `var()` 的声明（`calc(100dvh - var(--x))`）和自定义属性（`--h: 100dvh`）不起作用 —— 旧浏览器
 * 照样在计算时判无效。台式机和投影上 dvh 和 vh 本来就一样大，换掉不影响新浏览器的效果。
 *
 * 走访问器而不是正则替换文本：类名里的 `100dvh`（`.h-\[100dvh\]`）、字符串里的不会被误改。
 */
function viewportVisitor(counter: { n: number }) {
  return {
    Length(length: { unit: string; value: number }) {
      const m = NEW_VIEWPORT_UNIT.exec(length.unit)
      if (!m) return
      counter.n++
      return { unit: m[1], value: length.value }
    },
    Token: {
      dimension(token: { type: 'dimension'; unit: string; value: number }) {
        const m = NEW_VIEWPORT_UNIT.exec(token.unit)
        if (!m) return
        counter.n++
        return { ...token, unit: m[1] }
      },
    },
  }
}

interface CssResult {
  code: string
  changed: boolean
  failed: boolean
}

/**
 * 降级一段 CSS。「有没有改」的判据：带目标浏览器的输出和不带目标浏览器的输出（同样压缩）不一样，或者换过视口单位。
 * 没改就原样留着原文，不拿 lightningcss 重新排版过的那份去换 —— 少动一个字节就少一分把课件弄坏的可能。
 */
function downlevelCss(css: LightningCss, code: string, attribute: boolean, counter: { n: number }): CssResult {
  const before = counter.n
  try {
    const run = (targets: typeof TARGETS | undefined, visitor: ReturnType<typeof viewportVisitor> | undefined) => {
      const options = { filename: 'courseware.css', code: Buffer.from(code), minify: true, errorRecovery: true, targets, visitor } as const
      // 访问器的类型在 lightningcss 里是一大串泛型，这里只用到两个，按原生模块认的形状传
      return (attribute ? css.transformStyleAttribute(options as never) : css.transform(options as never)).code.toString()
    }
    const lowered = run(TARGETS, viewportVisitor(counter))
    const changed = counter.n > before || lowered !== run(undefined, undefined)
    return { code: changed ? lowered : code, changed, failed: false }
  } catch {
    counter.n = before
    return { code, changed: false, failed: true }
  }
}

// ---------------------------------------------------------------- 兼容检测（设计 5.3）

/**
 * 降级之后还可能留下的、Chrome 105 不认**而且会影响显示**的 CSS 写法。只影响细节的（`text-wrap: balance`、
 * `@starting-style` 这类不认也只是少个动画、折行不同）不报，免得警告多到没人看。版本照 caniuse（2026-12）。
 */
const CSS_FEATURES: { feature: string; pattern: RegExp; minChrome: number }[] = [
  { feature: 'oklch() / lab() 等新颜色函数', pattern: /(?<![\w-])(?:oklch|oklab|lab|lch)\(/gi, minChrome: 111 },
  { feature: 'color-mix()', pattern: /(?<![\w-])color-mix\(/gi, minChrome: 111 },
  { feature: 'light-dark()', pattern: /(?<![\w-])light-dark\(/gi, minChrome: 123 },
  { feature: 'dvh / svh / lvh 等新视口单位', pattern: /\d[dsl]v(?:h|w|min|max|i|b)\b/gi, minChrome: 108 },
  { feature: 'subgrid', pattern: /(?<![\w-])subgrid(?![\w-])/gi, minChrome: 117 },
  { feature: '@scope', pattern: /@scope\b/gi, minChrome: 118 },
]

/** 去掉 `@supports (…) { … }` 整块：里面的写法有浏览器自己判断，Chrome 105 会走块外的降级写法 */
function stripSupports(css: string) {
  let out = ''
  let i = 0
  for (;;) {
    const at = css.toLowerCase().indexOf('@supports', i)
    if (at < 0) return out + css.slice(i)
    const open = css.indexOf('{', at)
    if (open < 0) return out + css.slice(i)
    let depth = 1
    let j = open + 1
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++
      else if (css[j] === '}') depth--
      j++
    }
    out += css.slice(i, at)
    i = j
  }
}

type IssueKey = string
class IssueCollector {
  private issues = new Map<IssueKey, CoursewareIssue & { places: string[] }>()

  add(kind: CoursewareIssue['kind'], feature: string, minChrome: number | null, count: number, place: string) {
    const key = `${kind}\u0000${feature}`
    const issue = this.issues.get(key) ?? { kind, feature, minChrome, count: 0, where: '', places: [] }
    issue.count += count
    if (!issue.places.includes(place)) issue.places.push(place)
    this.issues.set(key, issue)
  }

  result(skippedScripts: number): CoursewareCompat {
    const issues = [...this.issues.values()].map(({ places, ...issue }) => ({
      ...issue,
      where: places.length > 3 ? `${places.slice(0, 3).join('、')} 等 ${places.length} 处` : places.join('、'),
    }))
    const versions = issues.flatMap((i) => (i.kind === 'syntax' || i.minChrome === null ? [] : [i.minChrome]))
    return { issues, minChrome: versions.length ? Math.max(...versions) : null, skippedScripts }
  }
}

/**
 * 逐条声明看。同一个规则里前面已经有一条同名、不带新写法的声明，这条就有兜底（lightningcss 降级颜色时常写成
 * `color:#40b1b7;color:lab(…)`，Chrome 105 认前一条），不报。CSS 是压缩过的或者是原文，按 `{` `}` `;` 粗切就够：
 * 选择器那一段也会被当成「声明」过一遍，但里面不会出现这些写法。
 */
function checkCss(code: string, place: string, issues: IssueCollector) {
  const text = stripSupports(code.replace(/\/\*[\s\S]*?\*\//g, ''))
  const counts = new Map<(typeof CSS_FEATURES)[number], number>()
  for (const body of text.split(/[{}]/)) {
    const plain = new Set<string>()
    for (const declaration of body.split(';')) {
      const colon = declaration.indexOf(':')
      if (colon < 0) continue
      const property = declaration.slice(0, colon).trim().toLowerCase()
      const value = declaration.slice(colon + 1)
      let modern = false
      for (const feature of CSS_FEATURES) {
        const count = value.match(feature.pattern)?.length ?? 0
        if (!count) continue
        modern = true
        if (!plain.has(property)) counts.set(feature, (counts.get(feature) ?? 0) + count)
      }
      if (!modern) plain.add(property)
    }
  }
  for (const [{ feature, minChrome }, count] of counts) issues.add('css', feature, minChrome, count, place)
}

/**
 * Chrome 105 认得全部 ES2022 语法。按 ES2022 解析不过、按更新的版本能过的，算兼容问题；
 * 哪个版本都过不了的，是脚本本身的语法错误（在哪个浏览器上都坏），单独报。
 * 新版本对应的 Chrome：ES2024 最早要 112（正则 v 标志），ES2025 要 123（导入属性），再往后按 134 估（using 声明）。
 */
const NEWER_SYNTAX: { version: AcornOptions['ecmaVersion']; feature: string; minChrome: number | null }[] = [
  // ES2023 只多了 hashbang，Chrome 74 就认，不算问题
  { version: 2023, feature: '', minChrome: null },
  { version: 2024, feature: 'ES2024 的新语法（如正则的 v 标志）', minChrome: 112 },
  { version: 2025, feature: 'ES2025 的新语法（如导入属性 with { type }）', minChrome: 123 },
  { version: 'latest', feature: 'ES2026 及以后的新语法', minChrome: 134 },
]

function parses(code: string, version: AcornOptions['ecmaVersion'], sourceType: 'script' | 'module') {
  try {
    parseJs(code, { ecmaVersion: version, sourceType })
    return null
  } catch (error) {
    return error as SyntaxError & { loc?: { line: number; column: number } }
  }
}

function checkScript(code: string, index: number, sourceType: 'script' | 'module', issues: IssueCollector) {
  const error = parses(code, 2022, sourceType)
  if (!error) return
  const line = error.loc ? `第 ${index} 段脚本第 ${error.loc.line} 行` : `第 ${index} 段脚本`
  for (const newer of NEWER_SYNTAX) {
    if (parses(code, newer.version, sourceType)) continue
    if (newer.minChrome !== null) issues.add('js', newer.feature, newer.minChrome, 1, line)
    return
  }
  // 去掉 acorn 报错末尾的「 (行:列)」，位置已经在 where 里了
  issues.add('syntax', error.message.replace(/\s*\(\d+:\d+\)$/, ''), null, 1, line)
}

// ---------------------------------------------------------------- 引用检查（设计 5.1）

const NOT_A_PROBLEM = /^(?:data:|blob:|#|javascript:|mailto:|tel:|about:)/i
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i

/**
 * 地址分成外链和相对路径两类。`<a>` / `<area>` 的外链不算：那是让人点着去的网站，不是页面要加载的资源，
 * 机房里点不开也不会让课件白屏；它们的相对路径照算（说明原来是好几个页面的文件夹）。
 */
class RefCollector {
  external = new Set<string>()
  relative = new Set<string>()

  add(raw: string | null, { link = false } = {}) {
    const ref = raw?.trim()
    if (!ref || NOT_A_PROBLEM.test(ref)) return
    if (EXTERNAL.test(ref)) {
      if (!link) this.external.add(ref)
    } else if (!/^[a-z][a-z0-9+.-]*:/i.test(ref)) {
      this.relative.add(ref)
    }
  }

  addCss(css: string) {
    for (const m of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)) this.add(decodeEntities(m[1] ?? m[2] ?? m[3] ?? ''))
    for (const m of css.matchAll(/@import\s+(?:url\()?\s*["']([^"']+)["']/gi)) this.add(m[1]!)
  }

  addModule(js: string) {
    for (const m of js.matchAll(/\bimport\s*(?:\(\s*|[\w*{}\s,$]+from\s*)["']([^"']+)["']/g)) this.add(m[1]!)
  }

  result(): CoursewareRefs {
    const cap = (set: Set<string>) => [...set].slice(0, 50)
    return { external: cap(this.external), relative: cap(this.relative) }
  }
}

// ---------------------------------------------------------------- 整个流程

export interface ProcessedCourseware {
  /** 网页自己的 `<title>`，没有为 null */
  title: string | null
  encoding: string
  play: Uint8Array
  refs: CoursewareRefs
  downlevel: CoursewareDownlevel
  compat: CoursewareCompat
}

export async function processCourseware(original: Uint8Array): Promise<ProcessedCourseware> {
  const css = await lightningCss()
  const sourceEncoding = detectEncoding(original)
  const text = new TextDecoder(sourceEncoding).decode(original)

  const refs = new RefCollector()
  const issues = new IssueCollector()
  const downlevel: CoursewareDownlevel = { blocks: 0, changedBlocks: 0, viewportUnits: 0, failedBlocks: 0 }
  const viewport = { n: 0 }
  let title: string | null = null
  let styleIndex = 0
  let scriptIndex = 0
  let attrIndex = 0
  let skippedScripts = 0

  const tagRefs = (tag: string) => {
    const name = /^<([\w:-]+)/.exec(tag)?.[1]?.toLowerCase() ?? ''
    const link = name === 'a' || name === 'area'
    for (const key of ['src', 'href', 'poster', 'data', 'xlink:href']) refs.add(attr(tag, key), { link })
    const srcset = attr(tag, 'srcset')
    if (srcset) for (const part of srcset.split(',')) refs.add(part.trim().split(/\s+/)[0] ?? '')
  }

  const output = text.replace(TOKEN, (token, scriptAttrs?: string, scriptBody?: string, styleAttrs?: string, styleBody?: string, titleBody?: string) => {
    if (token.startsWith('<!--')) return token

    if (scriptAttrs !== undefined) {
      const open = token.slice(0, token.indexOf('>') + 1)
      tagRefs(open)
      const type = (attr(scriptAttrs, 'type') ?? '').trim().toLowerCase()
      if (!JS_TYPES.has(type) || !scriptBody!.trim()) return token
      scriptIndex++
      if (type === 'module') refs.addModule(scriptBody!)
      if (scriptBody!.length > MAX_SCRIPT_CHARS) skippedScripts++
      else checkScript(scriptBody!, scriptIndex, type === 'module' ? 'module' : 'script', issues)
      return token
    }

    if (styleAttrs !== undefined) {
      styleIndex++
      downlevel.blocks++
      const result = downlevelCss(css, styleBody!, false, viewport)
      if (result.changed) downlevel.changedBlocks++
      if (result.failed) downlevel.failedBlocks++
      refs.addCss(result.code)
      checkCss(result.code, `第 ${styleIndex} 段 <style>`, issues)
      return result.changed ? `<style${styleAttrs}>${result.code}</style>` : token
    }

    if (titleBody !== undefined) {
      title ??= decodeEntities(titleBody).replace(/\s+/g, ' ').trim() || null
      return token
    }

    // 别的开始标签：资源地址 + style 属性
    tagRefs(token)
    return token.replace(/(\sstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/i, (all, lead: string, double?: string, single?: string) => {
      const value = decodeEntities(double ?? single ?? '')
      if (!value.trim()) return all
      attrIndex++
      downlevel.blocks++
      const result = downlevelCss(css, value, true, viewport)
      if (result.failed) downlevel.failedBlocks++
      refs.addCss(value)
      checkCss(result.code, 'style 属性', issues)
      if (!result.changed) return all
      downlevel.changedBlocks++
      const quote = double !== undefined ? '"' : "'"
      const escaped = result.code.replace(/&/g, '&amp;').replace(quote === '"' ? /"/g : /'/g, quote === '"' ? '&quot;' : '&#39;')
      return `${lead}${quote}${escaped}${quote}`
    })
  })

  downlevel.viewportUnits = viewport.n
  const changed = downlevel.changedBlocks > 0
  return {
    title,
    // 没改就是原文件本身（同一个 sha256）；改了就按 UTF-8 重新编码，放映时 Blob 的 charset 跟着换成 utf-8，
    // 它会盖过网页里原来的 <meta charset>（设计第 5 节实测过）
    encoding: changed ? 'utf-8' : sourceEncoding,
    play: changed ? new TextEncoder().encode(output) : original,
    refs: refs.result(),
    downlevel,
    compat: issues.result(skippedScripts),
  }
}

// ---------------------------------------------------------------- 存文件（设计 4.1）

export function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

export function coursewarePath(hash: string) {
  return join(config.coursewareDirectory, `${hash}.html`)
}

/**
 * 文件名就是内容的 sha256，写了就不再改：已经有了就不写。先写同目录下的临时文件再改名，
 * Syncthing 不会把写了一半的文件同步到机房。
 *
 * 已经有了的（删掉的课件又传了一遍、两个课件内容一样）把修改时间刷成现在：清理旧文件只删一天没动过的
 * （见 orphanCoursewareFiles），刷过之后，正在清理的那一下就不会把它当成没人用的删掉
 */
export async function storeCoursewareFile(bytes: Uint8Array) {
  const hash = sha256(bytes)
  const path = coursewarePath(hash)
  if (await stat(path).catch(() => null)) {
    const now = new Date()
    await utimes(path, now, now).catch(() => {})
    return hash
  }
  await mkdir(config.coursewareDirectory, { recursive: true })
  const temp = join(config.coursewareDirectory, `.${hash}.${randomBytes(4).toString('hex')}.tmp`)
  await writeFile(temp, bytes)
  await rename(temp, path)
  return hash
}

// ---------------------------------------------------------------- 清理旧文件（设计第 13 节）

/** 后端自己写的两种文件：课件本身，和写到一半断掉留下的临时文件（storeCoursewareFile 的命名）。别的一律不碰（Syncthing 的 .stfolder、.syncthing.*.tmp） */
const COURSEWARE_FILE = /^([0-9a-f]{64})\.html$/
const COURSEWARE_TEMP = /^\.[0-9a-f]{64}\.[0-9a-f]{8}\.tmp$/
/**
 * 只删这么久没动过的：上传是先落盘、再往库里插记录，刚写的文件在插记录之前看着也是「没人用」。
 * 一天远远盖过这段空档，也盖过 Syncthing 把另一边刚传的同步过来的时间
 */
export const COURSEWARE_ORPHAN_GRACE_MS = 24 * 3600 * 1000

/**
 * 磁盘上没有课件在用的文件：库里所有课件的原文件和放映用文件之外的、超过一天没动过的。
 * `referenced` 要在读目录**之前**查好：之后才插进库的那条，它的文件一定是刚写或刚刷过时间的，不会被算进来
 */
export async function orphanCoursewareFiles(referenced: Set<string>) {
  const names = await readdir(config.coursewareDirectory).catch(() => [] as string[])
  const cutoff = Date.now() - COURSEWARE_ORPHAN_GRACE_MS
  const orphans: { name: string; size: number }[] = []
  for (const name of names) {
    const hash = COURSEWARE_FILE.exec(name)?.[1]
    if (hash ? referenced.has(hash) : !COURSEWARE_TEMP.test(name)) continue
    const info = await stat(join(config.coursewareDirectory, name)).catch(() => null)
    if (info?.isFile() && info.mtimeMs < cutoff) orphans.push({ name, size: info.size })
  }
  return orphans
}

/** 删掉这些文件。删之前再看一眼修改时间：扫完到删之间有人传了同样内容的课件，文件时间会被刷新，就留着 */
export async function removeCoursewareFiles(files: { name: string }[]) {
  const cutoff = Date.now() - COURSEWARE_ORPHAN_GRACE_MS
  let count = 0
  let bytes = 0
  for (const { name } of files) {
    const path = join(config.coursewareDirectory, name)
    const info = await stat(path).catch(() => null)
    if (!info || info.mtimeMs >= cutoff) continue
    if (
      await unlink(path).then(
        () => true,
        () => false,
      )
    ) {
      count++
      bytes += info.size
    }
  }
  return { count, bytes }
}
