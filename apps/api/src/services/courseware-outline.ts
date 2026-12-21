/**
 * 课件的目录（教材 → 章 → 节 → 课件）和库的序列化，前台和后台共用。设计见
 * docs/specs/2026-12-18-courseware-design.md 第 3、4 节。
 */
import {
  COURSEWARE_ASSIGNED_DAYS,
  type AdminCourseware,
  type CoursewareBook,
  type CoursewareChapter,
  type CoursewareOutline,
  type CoursewareUsage,
} from '@oj2/contract'
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'

import { db, schema } from '../db'
import { calendarDay } from '../time'
import { sampleUser } from './users'

export function serializeBook(row: typeof schema.coursewareBook.$inferSelect): CoursewareBook {
  return { id: row.id, name: row.name, language: row.language, archived: row.archived } satisfies CoursewareBook
}

export async function listBooks({ includeArchived }: { includeArchived: boolean }) {
  const rows = await db
    .select()
    .from(schema.coursewareBook)
    .where(includeArchived ? undefined : eq(schema.coursewareBook.archived, false))
    .orderBy(asc(schema.coursewareBook.order), asc(schema.coursewareBook.id))
  return rows.map(serializeBook)
}

/** 一本教材的章 → 节 → 课件和题。教材不存在返回 null */
export async function loadOutline(bookId: number): Promise<CoursewareOutline | null> {
  const [book] = await db.select().from(schema.coursewareBook).where(eq(schema.coursewareBook.id, bookId)).limit(1)
  if (!book) return null
  const nodes = await db
    .select({ id: schema.coursewareChapter.id, parentId: schema.coursewareChapter.parentId, title: schema.coursewareChapter.title })
    .from(schema.coursewareChapter)
    .where(eq(schema.coursewareChapter.bookId, bookId))
    .orderBy(asc(schema.coursewareChapter.order), asc(schema.coursewareChapter.id))
  const sectionIds = nodes.flatMap((n) => (n.parentId === null ? [] : [n.id]))
  const items = sectionIds.length
    ? await db
        .select({
          sectionId: schema.coursewareSectionItem.sectionId,
          id: schema.courseware.id,
          title: schema.courseware.title,
          encoding: schema.courseware.encoding,
          compat: schema.courseware.compat,
        })
        .from(schema.coursewareSectionItem)
        .innerJoin(schema.courseware, eq(schema.courseware.id, schema.coursewareSectionItem.coursewareId))
        .where(inArray(schema.coursewareSectionItem.sectionId, sectionIds))
        .orderBy(asc(schema.coursewareSectionItem.order), asc(schema.coursewareSectionItem.id))
    : []
  // 只列题库里公开的：后来隐藏了、挪进比赛的发不成课堂任务（resolveLessonProblems 会拒），列出来只会让老师白点
  const problems = sectionIds.length
    ? await db
        .select({
          sectionId: schema.coursewareSectionProblem.sectionId,
          id: schema.problem.id,
          displayId: schema.problem.displayId,
          title: schema.problem.title,
        })
        .from(schema.coursewareSectionProblem)
        .innerJoin(schema.problem, eq(schema.problem.id, schema.coursewareSectionProblem.problemId))
        .where(and(inArray(schema.coursewareSectionProblem.sectionId, sectionIds), eq(schema.problem.visible, true), isNull(schema.problem.contestId)))
        .orderBy(asc(schema.coursewareSectionProblem.order))
    : []

  // 从这几节发过课堂任务的班，每个班只取最近一次（设计第 12 节）。day 是东八区日历日文本，按字符串比就是按日子比
  const assigned = sectionIds.length
    ? await db
        .select({
          sectionId: schema.classLesson.coursewareSectionId,
          className: schema.classLesson.className,
          day: sql<string>`max(${schema.classLesson.day})`,
        })
        .from(schema.classLesson)
        .where(
          and(
            inArray(schema.classLesson.coursewareSectionId, sectionIds),
            gte(schema.classLesson.day, calendarDay(Date.now() - COURSEWARE_ASSIGNED_DAYS * 86_400_000)),
          ),
        )
        .groupBy(schema.classLesson.coursewareSectionId, schema.classLesson.className)
        .orderBy(desc(sql`max(${schema.classLesson.day})`), asc(schema.classLesson.className))
    : []

  const chapters: CoursewareChapter[] = []
  const byId = new Map<number, CoursewareChapter>()
  for (const node of nodes) {
    if (node.parentId !== null) continue
    const chapter: CoursewareChapter = { id: node.id, title: node.title, sections: [] }
    chapters.push(chapter)
    byId.set(node.id, chapter)
  }
  const sections = new Map<number, CoursewareChapter['sections'][number]>()
  for (const node of nodes) {
    if (node.parentId === null) continue
    const section: CoursewareChapter['sections'][number] = { id: node.id, title: node.title, items: [], problems: [], assigned: [] }
    byId.get(node.parentId)?.sections.push(section)
    sections.set(node.id, section)
  }
  for (const item of items) {
    sections.get(item.sectionId)?.items.push({ id: item.id, title: item.title, encoding: item.encoding, minChrome: item.compat.minChrome })
  }
  for (const { sectionId, ...problem } of problems) {
    sections.get(sectionId)?.problems.push(problem)
  }
  for (const { sectionId, ...row } of assigned) {
    if (sectionId !== null) sections.get(sectionId)?.assigned.push(row)
  }
  return { book: serializeBook(book), chapters } satisfies CoursewareOutline
}

const section = alias(schema.coursewareChapter, 'section')
const chapter = alias(schema.coursewareChapter, 'chapter')

/** 课件被哪几节引用（删课件前列出来，库里也显示） */
async function usages(coursewareIds: number[]) {
  if (!coursewareIds.length) return new Map<number, CoursewareUsage[]>()
  const rows = await db
    .select({
      coursewareId: schema.coursewareSectionItem.coursewareId,
      bookId: schema.coursewareBook.id,
      bookName: schema.coursewareBook.name,
      chapterTitle: chapter.title,
      sectionId: section.id,
      sectionTitle: section.title,
    })
    .from(schema.coursewareSectionItem)
    .innerJoin(section, eq(section.id, schema.coursewareSectionItem.sectionId))
    .innerJoin(chapter, eq(chapter.id, section.parentId))
    .innerJoin(schema.coursewareBook, eq(schema.coursewareBook.id, section.bookId))
    .where(inArray(schema.coursewareSectionItem.coursewareId, coursewareIds))
    .orderBy(asc(schema.coursewareBook.order), asc(schema.coursewareBook.id), asc(chapter.order), asc(section.order))
  const map = new Map<number, CoursewareUsage[]>()
  for (const { coursewareId, ...usage } of rows) {
    const list = map.get(coursewareId) ?? []
    list.push(usage satisfies CoursewareUsage)
    map.set(coursewareId, list)
  }
  return map
}

/** 库里的课件，`id` 不给就是全部（最近更新的在前） */
export async function loadCoursewares(id?: number): Promise<AdminCourseware[]> {
  const rows = await db
    .select({ courseware: schema.courseware, user: schema.user, realName: schema.userProfile.realName })
    .from(schema.courseware)
    .innerJoin(schema.user, eq(schema.user.id, schema.courseware.uploadedById))
    .leftJoin(schema.userProfile, eq(schema.userProfile.userId, schema.user.id))
    .where(id === undefined ? undefined : eq(schema.courseware.id, id))
    .orderBy(sql`${schema.courseware.updatedAt} desc`, sql`${schema.courseware.id} desc`)
  const used = await usages(rows.map((r) => r.courseware.id))
  return rows.map(
    ({ courseware: c, user, realName }) =>
      ({
        id: c.id,
        title: c.title,
        description: c.description,
        size: c.size,
        encoding: c.encoding,
        refs: c.refs,
        downlevel: c.downlevel,
        compat: c.compat,
        usedBy: used.get(c.id) ?? [],
        uploadedBy: sampleUser(user, realName),
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      }) satisfies AdminCourseware,
  )
}
