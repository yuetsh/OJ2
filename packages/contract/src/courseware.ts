import { z } from 'zod'

import { sampleUserSchema } from './common'
import type { RawResponse } from './endpoints'

/**
 * 「课件」：老师上课放的动态讲解网页，按教材章节存放、点开就放。设计见
 * docs/specs/2026-12-18-courseware-design.md。目录只给老师（TEACHER_ROLES）；学生只能看老师打开了「学生可看」的
 * 那几个课件（设计第 15 节）。
 *
 * 结构：教材（book）→ 章 → 节 → 节里挂的课件。课件单独成库，节里存的是引用。
 */

export const COURSEWARE_LANGUAGES = ['c', 'python'] as const
export type CoursewareLanguage = (typeof COURSEWARE_LANGUAGES)[number]

/**
 * 单个课件的上限（设计 4.2）。原来定 100MB，实测 90MB 的文件处理时后端内存峰值约 800MB（services/courseware.ts
 * 要把整份解码成字符串再生成一份），课件又不需要配音、一般 10–20MB，2026-12-20 降到 30MB
 */
export const COURSEWARE_MAX_BYTES = 30 * 1024 * 1024

export const COURSEWARE_TITLE_MAX = 128
export const COURSEWARE_CHAPTER_TITLE_MAX = 200
/** 一本教材最多多少章、一章最多多少节、一节最多挂几个课件 */
export const COURSEWARE_MAX_CHAPTERS = 100
export const COURSEWARE_MAX_SECTIONS = 100
export const COURSEWARE_MAX_ITEMS = 30
/** 一节最多挂几道题：和课堂任务一次最多布置的一样（task.ts 的 classLessonRequestSchema），免得挂上了发不出去 */
export const COURSEWARE_MAX_PROBLEMS = 20
/** 一节最多对上几课自学课 */
export const COURSEWARE_MAX_TUTORIALS = 10

// ---------------------------------------------------------------- 上传时的检查结果（设计 5.1、5.3）

/** 引用检查：外链（机房出不了外网）和相对路径（原本是个文件夹，只传了 HTML） */
export const coursewareRefsSchema = z.object({
  external: z.array(z.string()),
  relative: z.array(z.string()),
})

/** 降级做了哪些改动 */
export const coursewareDownlevelSchema = z.object({
  /** 处理了几段 CSS（`<style>` 和 `style="…"` 各算一段），其中有几段真的改了 */
  blocks: z.number().int(),
  changedBlocks: z.number().int(),
  /** `dvh` / `svh` / `lvh` 这类换成了 `vh` 的处数 */
  viewportUnits: z.number().int(),
  /** CSS 解析不了、原样留着的段数（多半是课件自己的 CSS 写错了） */
  failedBlocks: z.number().int(),
})

export const COURSEWARE_ISSUE_KINDS = ['css', 'js', 'syntax'] as const
/**
 * 兼容检测查出来的一处问题。`kind`：css = 降级后还剩的新 CSS 写法；js = 脚本用了 Chrome 105 不认的新语法；
 * syntax = 脚本本身有语法错误（在哪个浏览器上都坏，不是兼容问题）。
 * `minChrome`：要 Chrome 几才认，syntax 为 null。`where`：出现在第几段脚本 / 哪段 CSS，给老师定位用。
 */
export const coursewareIssueSchema = z.object({
  kind: z.enum(COURSEWARE_ISSUE_KINDS),
  feature: z.string(),
  minChrome: z.number().int().nullable(),
  count: z.number().int(),
  where: z.string(),
})

export const coursewareCompatSchema = z.object({
  issues: z.array(coursewareIssueSchema),
  /** 所有兼容问题里要求最高的 Chrome 版本；没有兼容问题时为 null。放映页拿它和浏览器版本比 */
  minChrome: z.number().int().nullable(),
  /** 太大没解析的脚本段数（见 services/courseware.ts 的上限） */
  skippedScripts: z.number().int(),
})

// ---------------------------------------------------------------- 库

export const coursewareUsageSchema = z.object({
  bookId: z.number().int(),
  bookName: z.string(),
  chapterTitle: z.string(),
  sectionId: z.number().int(),
  sectionTitle: z.string(),
})

export const adminCoursewareSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  description: z.string(),
  /** 原文件的字节数 */
  size: z.number().int(),
  /** 放映用文件的编码，放映时 Blob 的 type 带上它（设计第 5 节） */
  encoding: z.string(),
  refs: coursewareRefsSchema,
  downlevel: coursewareDownlevelSchema,
  compat: coursewareCompatSchema,
  studentVisible: z.boolean(),
  usedBy: z.array(coursewareUsageSchema),
  uploadedBy: sampleUserSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})

/**
 * 磁盘上没有课件在用的旧文件（重新上传、删课件之后留下的），后台「清理旧文件」用。
 * 查的时候是能删多少，删的时候是删了多少（设计第 13 节）
 */
export const coursewareOrphanFilesSchema = z.object({
  count: z.number().int(),
  bytes: z.number().int(),
})

export const updateCoursewareRequestSchema = z.object({
  title: z.string().trim().min(1).max(COURSEWARE_TITLE_MAX),
  description: z.string().max(2000),
})

// ---------------------------------------------------------------- 教材与目录

export const coursewareBookSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  language: z.enum(COURSEWARE_LANGUAGES),
  archived: z.boolean(),
})

export const saveCoursewareBookRequestSchema = z.object({
  name: z.string().trim().min(1).max(64),
  language: z.enum(COURSEWARE_LANGUAGES),
  archived: z.boolean(),
})

export const reorderCoursewareBooksRequestSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(1000),
})

/**
 * 后台整本目录一起存（和「数据分析」的步骤同一个路数）：带 id 的改、不带的建、原来有而这次没出现的删掉。
 * 顺序就是数组顺序。节里的 `items` 是课件 id，按放映顺序排；`problems` 是这一节讲完练的题，给展示题号
 * （选题弹框交回来的就是它），按布置顺序排，只收题库里公开的题。不带 `problems` = 这一节的题不动
 * （加这一项之前打开的目录页发的就是这种，别让它一保存就把题清掉）。`tutorials` 是对应的自学课 id，不带同样是不动。
 */
export const coursewareOutlineSectionInputSchema = z.object({
  id: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(COURSEWARE_CHAPTER_TITLE_MAX),
  items: z.array(z.number().int().positive()).max(COURSEWARE_MAX_ITEMS),
  problems: z.array(z.string().trim().min(1)).max(COURSEWARE_MAX_PROBLEMS).optional(),
  tutorials: z.array(z.number().int().positive()).max(COURSEWARE_MAX_TUTORIALS).optional(),
})

export const coursewareOutlineChapterInputSchema = z.object({
  id: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(COURSEWARE_CHAPTER_TITLE_MAX),
  sections: z.array(coursewareOutlineSectionInputSchema).max(COURSEWARE_MAX_SECTIONS),
})

export const saveCoursewareOutlineRequestSchema = z.object({
  chapters: z.array(coursewareOutlineChapterInputSchema).max(COURSEWARE_MAX_CHAPTERS),
})

/** 目录里一个课件的样子：前台目录、放映页的上一个 / 下一个、后台目录编辑都用它 */
export const coursewareItemSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  encoding: z.string(),
  /** 兼容检测的结论，放映页的旧浏览器提醒用（设计第 6 节） */
  minChrome: z.number().int().nullable(),
  /** 学生能不能看（设计第 15 节）。默认不能，老师讲完课再打开 */
  studentVisible: z.boolean(),
})

export const setCoursewareVisibilityRequestSchema = z.object({ studentVisible: z.boolean() })

/** 节对应的一课自学课。只列公开的；`step` 是它在那门课里的第几课，前端拼 /learn/:type/:step 用 */
export const coursewareTutorialSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  type: z.enum(COURSEWARE_LANGUAGES),
  step: z.number().int(),
})

/** 学生看得到的一节：只有打开了「学生可看」的课件，一个都没有的节不列（设计第 15 节） */
export const openCoursewareSectionSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  chapterTitle: z.string(),
  bookName: z.string(),
  language: z.enum(COURSEWARE_LANGUAGES),
  items: z.array(z.object({ id: z.number().int(), title: z.string() })),
})

/** 节里挂的一道题。只列题库里公开的（后来被隐藏、挪进比赛的不列，下次保存目录时也就摘掉了） */
export const coursewareProblemSchema = z.object({
  id: z.number().int(),
  displayId: z.string(),
  title: z.string(),
})

/** 这一节的题发给过哪个班、最近一次是哪天（东八区日历日 YYYY-MM-DD） */
export const coursewareAssignedSchema = z.object({
  className: z.string(),
  day: z.string(),
})

/** 「发给过哪些班」只看最近这么多天：大约一学期，去年教过的班不再列出来 */
export const COURSEWARE_ASSIGNED_DAYS = 150

export const coursewareSectionSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  items: z.array(coursewareItemSchema),
  problems: z.array(coursewareProblemSchema),
  tutorials: z.array(coursewareTutorialSchema),
  /** 最近 COURSEWARE_ASSIGNED_DAYS 天里，从这一节发过课堂任务的班，最近发的在前（设计第 12 节） */
  assigned: z.array(coursewareAssignedSchema),
})

export const coursewareChapterSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  sections: z.array(coursewareSectionSchema),
})

export const coursewareOutlineSchema = z.object({
  book: coursewareBookSchema,
  chapters: z.array(coursewareChapterSchema),
})

export type CoursewareRefs = z.infer<typeof coursewareRefsSchema>
export type CoursewareDownlevel = z.infer<typeof coursewareDownlevelSchema>
export type CoursewareIssue = z.infer<typeof coursewareIssueSchema>
export type CoursewareCompat = z.infer<typeof coursewareCompatSchema>
export type CoursewareUsage = z.infer<typeof coursewareUsageSchema>
export type AdminCourseware = z.infer<typeof adminCoursewareSchema>
export type CoursewareOrphanFiles = z.infer<typeof coursewareOrphanFilesSchema>
export type UpdateCoursewareRequest = z.infer<typeof updateCoursewareRequestSchema>
export type CoursewareBook = z.infer<typeof coursewareBookSchema>
export type SaveCoursewareBookRequest = z.infer<typeof saveCoursewareBookRequestSchema>
export type ReorderCoursewareBooksRequest = z.infer<typeof reorderCoursewareBooksRequestSchema>
export type CoursewareOutlineSectionInput = z.infer<typeof coursewareOutlineSectionInputSchema>
export type CoursewareOutlineChapterInput = z.infer<typeof coursewareOutlineChapterInputSchema>
export type SaveCoursewareOutlineRequest = z.infer<typeof saveCoursewareOutlineRequestSchema>
export type CoursewareItem = z.infer<typeof coursewareItemSchema>
export type SetCoursewareVisibilityRequest = z.infer<typeof setCoursewareVisibilityRequestSchema>
export type CoursewareTutorial = z.infer<typeof coursewareTutorialSchema>
export type OpenCoursewareSection = z.infer<typeof openCoursewareSectionSchema>
export type CoursewareProblem = z.infer<typeof coursewareProblemSchema>
export type CoursewareAssigned = z.infer<typeof coursewareAssignedSchema>
export type CoursewareSection = z.infer<typeof coursewareSectionSchema>
export type CoursewareChapter = z.infer<typeof coursewareChapterSchema>
export type CoursewareOutline = z.infer<typeof coursewareOutlineSchema>

export interface CoursewareEndpoints {
  /** 前台目录页顶上那排标签：没归档的教材 */
  'GET /courseware/books': { response: CoursewareBook[] }
  /** 一本教材的章 → 节 → 课件。归档的教材前台拿不到 */
  'GET /courseware/books/:id': { response: CoursewareOutline }
  /** 放映页要的一个课件的标题、编码、兼容结论（后台预览、学生打开时没有所在的节，拿不到目录）。学生只拿得到「学生可看」的 */
  'GET /courseware/items/:id': { response: CoursewareItem }
  /** 「学生可看」的开关，只有老师能拨 */
  'PUT /courseware/items/:id/visibility': { body: SetCoursewareVisibilityRequest; response: CoursewareItem }
  /** 学生看得到的课件，按教材 → 章 → 节的顺序。归档的教材不列 */
  'GET /courseware/open': { response: OpenCoursewareSection[] }
  /**
   * 学生同样只拿得到「学生可看」的。放映用的文件（降级之后的），endpointUrl 拼地址、authFetch 取成 Blob。带 ETag（sha256），
   * 机房还没同步到文件时回 503 `courseware-not-synced`
   */
  'GET /courseware/files/:id': { response: RawResponse }

  'GET /admin/coursewares': { response: AdminCourseware[] }
  /** 上传一个新课件（FormData：file，可选 title）。标题不给就取网页的 `<title>`，再没有就用文件名 */
  'POST /admin/coursewares': { body: FormData; response: AdminCourseware }
  'GET /admin/coursewares/:id': { response: AdminCourseware }
  'PUT /admin/coursewares/:id': { body: UpdateCoursewareRequest; response: AdminCourseware }
  /** 重新上传：换掉文件，所有引用处一起更新（FormData：file） */
  'POST /admin/coursewares/:id/file': { body: FormData; response: AdminCourseware }
  /** 删课件连同所有节里的引用（前端先列出被哪几节引用、确认后再删） */
  'DELETE /admin/coursewares/:id': { response: null }
  /**
   * 清理旧文件：GET 看能删多少，DELETE 真删、回删了多少。只删一天没动过的。路径不放在 /coursewares/ 下面：
   * 会和 /coursewares/:id 撞。只看这一边的磁盘，删掉的由 Syncthing 同步到另一边
   */
  'GET /admin/courseware-orphan-files': { response: CoursewareOrphanFiles }
  'DELETE /admin/courseware-orphan-files': { response: CoursewareOrphanFiles }

  'GET /admin/courseware-books': { response: CoursewareBook[] }
  'POST /admin/courseware-books': { body: SaveCoursewareBookRequest; response: CoursewareBook }
  'PUT /admin/courseware-books/:id': { body: SaveCoursewareBookRequest; response: CoursewareBook }
  /** 删教材连同它的章节和节里的引用（课件本身留在库里） */
  'DELETE /admin/courseware-books/:id': { response: null }
  /** 拖动排序。路径不叫 /courseware-books/order：会和 /courseware-books/:id 撞 */
  'PUT /admin/courseware-book-order': { body: ReorderCoursewareBooksRequest; response: null }
  /** 后台的目录：归档的也拿得到 */
  'GET /admin/courseware-books/:id/outline': { response: CoursewareOutline }
  'PUT /admin/courseware-books/:id/outline': { body: SaveCoursewareOutlineRequest; response: CoursewareOutline }
}
