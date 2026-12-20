/**
 * 粘贴书的目录文本一次生成章和节（设计第 6 节）。每行一条，按这几条判断：
 *
 * - 「第 X 章 / 单元 / 部分 / 篇」开头的是章；
 * - 「第 X 节」开头、「1.1」这种带点的编号开头、或者行首有缩进的是节；
 * - 别的行（不缩进、没有上面的标记）算章。
 *
 * 节前面还没出现过章的，放进一个叫「（未分章）」的章里。章下面一节都没有的，建一个同名的节
 * （课件只挂在节上，设计第 4 节）。生成之后照样可以改名、调顺序、增删。
 */
export interface ParsedChapter {
  title: string
  sections: string[]
}

const NUM = '[0-9０-９一二三四五六七八九十百零〇两]+'
const CHAPTER = new RegExp(`^第\\s*${NUM}\\s*(?:章|单元|部分|篇)`)
const SECTION = new RegExp(`^(?:第\\s*${NUM}\\s*节|\\d+\\s*[.．]\\s*\\d+)`)

export function parseOutline(text: string): ParsedChapter[] {
  const chapters: ParsedChapter[] = []
  for (const raw of text.split(/\r?\n/)) {
    const title = raw.trim().slice(0, 200)
    if (!title) continue
    const indented = /^[\s\u3000]/.test(raw)
    const isChapter = CHAPTER.test(title) || (!indented && !SECTION.test(title))
    if (isChapter) {
      chapters.push({ title, sections: [] })
    } else {
      if (!chapters.length) chapters.push({ title: '（未分章）', sections: [] })
      chapters[chapters.length - 1]!.sections.push(title)
    }
  }
  for (const chapter of chapters) if (!chapter.sections.length) chapter.sections.push(chapter.title)
  return chapters
}
