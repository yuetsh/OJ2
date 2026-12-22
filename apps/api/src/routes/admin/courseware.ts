/**
 * 后台「课件」：课件库（上传、重新上传、改标题、删）和教材目录（建教材、归档、整本目录一起存）。
 * 设计见 docs/specs/2026-12-18-courseware-design.md 第 6 节。所有老师都能传、改、删，不做归属和审核（设计第 2 节第 7 条）。
 */
import {
  COURSEWARE_MAX_BYTES,
  COURSEWARE_TITLE_MAX,
  reorderCoursewareBooksRequestSchema,
  saveCoursewareBookRequestSchema,
  saveCoursewareOutlineRequestSchema,
  updateCoursewareRequestSchema,
} from '@oj2/contract'
import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { Hono, type Context } from 'hono'

import { requireTeacher, type AppEnv } from '../../auth/middleware'
import { db, schema } from '../../db'
import { endpoints } from '../../endpoint'
import { failure, parseBody } from '../../http'
import { orphanCoursewareFiles, processCourseware, removeCoursewareFiles, storeCoursewareFile } from '../../services/courseware'
import { listBooks, loadCoursewares, loadOutline, publicTutorials, serializeBook } from '../../services/courseware-outline'
import { resolveLessonProblems } from '../../services/lesson'
import { queryInteger } from '../helpers'

export const adminCoursewareRoutes = new Hono<AppEnv>()
const route = endpoints(adminCoursewareRoutes, '/admin')

const idParam = (c: Context, name = 'id') => queryInteger(c.req.param(name), 0, { min: 1 })

// ---------------------------------------------------------------- 课件库

/**
 * 读上传的文件并跑一遍处理流程（services/courseware.ts），原文件和放映用文件都落盘。
 * 只收单个 .html（设计第 2 节第 8 条）；有问题的不拦截，检查结果记在课件上。
 */
async function receiveFile(c: Context) {
  const form = await c.req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return { ok: false, response: failure(c, 400, 'invalid-request', '没收到文件') } as const
  if (!/\.html?$/i.test(file.name)) return { ok: false, response: failure(c, 400, 'invalid-courseware', '只收单个 .html 文件') } as const
  if (file.size === 0) return { ok: false, response: failure(c, 400, 'invalid-courseware', '文件是空的') } as const
  if (file.size > COURSEWARE_MAX_BYTES)
    return { ok: false, response: failure(c, 400, 'courseware-too-large', `一个课件最大 ${COURSEWARE_MAX_BYTES / 1024 / 1024}MB`) } as const
  const original = new Uint8Array(await file.arrayBuffer())
  const processed = await processCourseware(original)
  const [originalSha256, playSha256] = await Promise.all([storeCoursewareFile(original), storeCoursewareFile(processed.play)])
  const title = form?.get('title')
  const fallbackTitle = (typeof title === 'string' && title.trim()) || processed.title || file.name.replace(/\.html?$/i, '')
  return {
    ok: true,
    fallbackTitle: fallbackTitle.slice(0, COURSEWARE_TITLE_MAX),
    values: {
      originalSha256,
      playSha256,
      size: original.length,
      encoding: processed.encoding,
      refs: processed.refs,
      downlevel: processed.downlevel,
      compat: processed.compat,
    },
  } as const
}

route('GET /admin/coursewares', requireTeacher, async (c, ok) => ok(await loadCoursewares()))

route('POST /admin/coursewares', requireTeacher, async (c, ok) => {
  const received = await receiveFile(c)
  if (!received.ok) return received.response
  const now = new Date().toISOString()
  const [created] = await db
    .insert(schema.courseware)
    .values({ ...received.values, title: received.fallbackTitle, uploadedById: c.get('user')!.id, createdAt: now, updatedAt: now })
    .returning({ id: schema.courseware.id })
  return ok((await loadCoursewares(created!.id))[0]!, 201)
})

route('GET /admin/coursewares/:id', requireTeacher, async (c, ok) => {
  const [courseware] = await loadCoursewares(idParam(c))
  if (!courseware) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
  return ok(courseware)
})

route('PUT /admin/coursewares/:id', requireTeacher, async (c, ok) => {
  const id = idParam(c)
  const parsed = await parseBody(c, updateCoursewareRequestSchema)
  if (!parsed.success) return parsed.response
  const updated = await db
    .update(schema.courseware)
    .set({ ...parsed.data, updatedAt: new Date().toISOString() })
    .where(eq(schema.courseware.id, id))
    .returning({ id: schema.courseware.id })
  if (!updated.length) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
  return ok((await loadCoursewares(id))[0]!)
})

/**
 * 重新上传：换掉文件、更新 sha256 和时间，标题不动，所有引用处一起更新（设计第 3 节）。
 * 不留历史版本；旧文件留在磁盘上，在「清理旧文件」里删（下面，设计第 13 节）
 */
route('POST /admin/coursewares/:id/file', requireTeacher, async (c, ok) => {
  const id = idParam(c)
  const [existing] = await db.select({ id: schema.courseware.id }).from(schema.courseware).where(eq(schema.courseware.id, id)).limit(1)
  if (!existing) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
  const received = await receiveFile(c)
  if (!received.ok) return received.response
  const updated = await db
    .update(schema.courseware)
    .set({ ...received.values, uploadedById: c.get('user')!.id, updatedAt: new Date().toISOString() })
    .where(eq(schema.courseware.id, id))
    .returning({ id: schema.courseware.id })
  if (!updated.length) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
  return ok((await loadCoursewares(id))[0]!)
})

route('DELETE /admin/coursewares/:id', requireTeacher, async (c, ok) => {
  // 节里的引用跟着没（courseware_section_item.courseware_id CASCADE）；文件留在磁盘上，在「清理旧文件」里删
  const deleted = await db
    .delete(schema.courseware)
    .where(eq(schema.courseware.id, idParam(c)))
    .returning({ id: schema.courseware.id })
  if (!deleted.length) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
  return ok(null)
})

// ---------------------------------------------------------------- 清理旧文件

/**
 * 重新上传、删课件都不删磁盘上的文件（设计 4.1），留下的在这里清（设计第 13 节）。
 * 库里引用的要在读目录之前查好，理由见 orphanCoursewareFiles。两边连的是同一个库，所以在哪一边判「没人用」
 * 结论都一样；删掉的由 Syncthing 同步到另一边
 */
async function findOrphans() {
  const rows = await db.select({ original: schema.courseware.originalSha256, play: schema.courseware.playSha256 }).from(schema.courseware)
  return orphanCoursewareFiles(new Set(rows.flatMap((r) => [r.original, r.play])))
}

route('GET /admin/courseware-orphan-files', requireTeacher, async (c, ok) => {
  const orphans = await findOrphans()
  return ok({ count: orphans.length, bytes: orphans.reduce((n, f) => n + f.size, 0) })
})

route('DELETE /admin/courseware-orphan-files', requireTeacher, async (c, ok) => ok(await removeCoursewareFiles(await findOrphans())))

// ---------------------------------------------------------------- 教材

route('GET /admin/courseware-books', requireTeacher, async (c, ok) => ok(await listBooks({ includeArchived: true })))

route('POST /admin/courseware-books', requireTeacher, async (c, ok) => {
  const parsed = await parseBody(c, saveCoursewareBookRequestSchema)
  if (!parsed.success) return parsed.response
  const [created] = await db
    .insert(schema.coursewareBook)
    .values({
      ...parsed.data,
      // 新建的排最后
      order: sql`(select coalesce(max("order"), 0) + 1 from "courseware_book")`,
      createdAt: new Date().toISOString(),
    })
    .returning()
  return ok(serializeBook(created!), 201)
})

/** 拖动排序。路径不叫 /courseware-books/order：会和下面的 /courseware-books/:id 撞 */
route('PUT /admin/courseware-book-order', requireTeacher, async (c, ok) => {
  const parsed = await parseBody(c, reorderCoursewareBooksRequestSchema)
  if (!parsed.success) return parsed.response
  await db.transaction(async (tx) => {
    for (const [index, id] of parsed.data.ids.entries()) {
      await tx
        .update(schema.coursewareBook)
        .set({ order: index + 1 })
        .where(eq(schema.coursewareBook.id, id))
    }
  })
  return ok(null)
})

route('PUT /admin/courseware-books/:id', requireTeacher, async (c, ok) => {
  const parsed = await parseBody(c, saveCoursewareBookRequestSchema)
  if (!parsed.success) return parsed.response
  const [updated] = await db
    .update(schema.coursewareBook)
    .set(parsed.data)
    .where(eq(schema.coursewareBook.id, idParam(c)))
    .returning()
  if (!updated) return failure(c, 404, 'courseware-book-not-found', '这本教材不存在')
  return ok(serializeBook(updated))
})

route('DELETE /admin/courseware-books/:id', requireTeacher, async (c, ok) => {
  // 章节和节里的引用跟着没（都是 CASCADE），课件本身留在库里
  const deleted = await db
    .delete(schema.coursewareBook)
    .where(eq(schema.coursewareBook.id, idParam(c)))
    .returning({ id: schema.coursewareBook.id })
  if (!deleted.length) return failure(c, 404, 'courseware-book-not-found', '这本教材不存在')
  return ok(null)
})

// ---------------------------------------------------------------- 目录

route('GET /admin/courseware-books/:id/outline', requireTeacher, async (c, ok) => {
  const outline = await loadOutline(idParam(c))
  if (!outline) return failure(c, 404, 'courseware-book-not-found', '这本教材不存在')
  return ok(outline)
})

/**
 * 整本目录一起存（目录编辑页只有一个「保存」）。章、节按数组顺序排：带 id 的改、不带的建、原来有而这次没出现的删掉
 * （节里的引用跟着没，课件本身留在库里）。节可以挪到别的章下面。节里的课件、题、自学课整串换掉（没带题、没带自学课的不动）。
 */
route('PUT /admin/courseware-books/:id/outline', requireTeacher, async (c, ok) => {
  const bookId = idParam(c)
  const parsed = await parseBody(c, saveCoursewareOutlineRequestSchema)
  if (!parsed.success) return parsed.response
  const { chapters } = parsed.data

  const [book] = await db.select({ id: schema.coursewareBook.id }).from(schema.coursewareBook).where(eq(schema.coursewareBook.id, bookId)).limit(1)
  if (!book) return failure(c, 404, 'courseware-book-not-found', '这本教材不存在')

  const nodes = await db
    .select({ id: schema.coursewareChapter.id, parentId: schema.coursewareChapter.parentId })
    .from(schema.coursewareChapter)
    .where(eq(schema.coursewareChapter.bookId, bookId))
  const existingChapters = new Set(nodes.flatMap((n) => (n.parentId === null ? [n.id] : [])))
  const existingSections = new Set(nodes.flatMap((n) => (n.parentId === null ? [] : [n.id])))
  const sections = chapters.flatMap((ch) => ch.sections)
  if (chapters.some((ch) => ch.id !== undefined && !existingChapters.has(ch.id)) || sections.some((s) => s.id !== undefined && !existingSections.has(s.id))) {
    return failure(c, 409, 'stale-outline', '目录已经被别人改过了，刷新一下再改')
  }
  for (const s of sections) {
    if (new Set(s.items).size !== s.items.length) return failure(c, 400, 'invalid-request', `「${s.title}」里同一个课件挂了两次`)
  }
  // 节里的题：题号 → problem.id，和布置课堂任务同一个口径（只认公开的、不在比赛里的，有对不上的整个拒掉并点名）。
  // 这里不看语言和做什么：那是发成课堂任务时才选的，到时候 PUT /task/lesson 再查一遍
  const problemIdsBySection = new Map<(typeof sections)[number], number[]>()
  for (const s of sections) {
    if (!s.problems?.length) continue
    if (new Set(s.problems.map((id) => id.toLowerCase())).size !== s.problems.length)
      return failure(c, 400, 'invalid-request', `「${s.title}」里同一道题挂了两次`)
    const resolved = await resolveLessonProblems(s.problems, null)
    if ('code' in resolved) return failure(c, 400, resolved.code, `「${s.title}」：${resolved.message}`)
    problemIdsBySection.set(s, resolved.problemIds)
  }
  const coursewareIds = [...new Set(sections.flatMap((s) => s.items))]
  if (coursewareIds.length) {
    const found = await db.select({ id: schema.courseware.id }).from(schema.courseware).where(inArray(schema.courseware.id, coursewareIds))
    if (found.length !== coursewareIds.length) return failure(c, 409, 'stale-outline', '有的课件已经被删掉了，刷新一下再改')
  }

  // 自学课只认公开的，不公开的学生打不开
  if (sections.some((s) => s.tutorials?.length)) {
    const known = new Set((await publicTutorials()).map((t) => t.id))
    for (const s of sections) {
      if (new Set(s.tutorials).size !== (s.tutorials?.length ?? 0)) return failure(c, 400, 'invalid-request', `「${s.title}」里同一课自学课挂了两次`)
      if (s.tutorials?.some((id) => !known.has(id))) return failure(c, 409, 'stale-outline', `「${s.title}」：有的自学课已经删掉或者不公开了，刷新一下再改`)
    }
  }

  await db.transaction(async (tx) => {
    const keepChapters = new Set(chapters.flatMap((ch) => (ch.id === undefined ? [] : [ch.id])))
    const keepSections = new Set(sections.flatMap((s) => (s.id === undefined ? [] : [s.id])))
    const removedSections = [...existingSections].filter((id) => !keepSections.has(id))
    const removedChapters = [...existingChapters].filter((id) => !keepChapters.has(id))
    // 先删节再删章：要留的节可能正从一个要删的章底下挪走，先把它挪过去再删章就不会被连坐，所以章放在最后删
    if (removedSections.length) await tx.delete(schema.coursewareChapter).where(inArray(schema.coursewareChapter.id, removedSections))

    for (const [chapterOrder, chapter] of chapters.entries()) {
      let chapterId = chapter.id
      if (chapterId === undefined) {
        const [row] = await tx
          .insert(schema.coursewareChapter)
          .values({ bookId, parentId: null, title: chapter.title, order: chapterOrder })
          .returning({ id: schema.coursewareChapter.id })
        chapterId = row!.id
      } else {
        await tx
          .update(schema.coursewareChapter)
          .set({ title: chapter.title, order: chapterOrder })
          .where(and(eq(schema.coursewareChapter.id, chapterId), isNull(schema.coursewareChapter.parentId)))
      }
      for (const [sectionOrder, section] of chapter.sections.entries()) {
        let sectionId = section.id
        if (sectionId === undefined) {
          const [row] = await tx
            .insert(schema.coursewareChapter)
            .values({ bookId, parentId: chapterId, title: section.title, order: sectionOrder })
            .returning({ id: schema.coursewareChapter.id })
          sectionId = row!.id
        } else {
          await tx
            .update(schema.coursewareChapter)
            .set({ parentId: chapterId, title: section.title, order: sectionOrder })
            .where(and(eq(schema.coursewareChapter.id, sectionId), isNotNull(schema.coursewareChapter.parentId)))
          await tx.delete(schema.coursewareSectionItem).where(eq(schema.coursewareSectionItem.sectionId, sectionId))
          if (section.problems) await tx.delete(schema.coursewareSectionProblem).where(eq(schema.coursewareSectionProblem.sectionId, sectionId))
          if (section.tutorials) await tx.delete(schema.coursewareSectionTutorial).where(eq(schema.coursewareSectionTutorial.sectionId, sectionId))
        }
        if (section.items.length) {
          await tx.insert(schema.coursewareSectionItem).values(section.items.map((coursewareId, order) => ({ sectionId: sectionId!, coursewareId, order })))
        }
        if (section.tutorials?.length) {
          await tx.insert(schema.coursewareSectionTutorial).values(section.tutorials.map((tutorialId, order) => ({ sectionId: sectionId!, tutorialId, order })))
        }
        const problemIds = problemIdsBySection.get(section)
        if (problemIds?.length) {
          await tx.insert(schema.coursewareSectionProblem).values(problemIds.map((problemId, order) => ({ sectionId: sectionId!, problemId, order })))
        }
      }
    }
    if (removedChapters.length) await tx.delete(schema.coursewareChapter).where(inArray(schema.coursewareChapter.id, removedChapters))
  })
  return ok((await loadOutline(bookId))!)
})
