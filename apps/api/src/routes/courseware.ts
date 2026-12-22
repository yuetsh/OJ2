/**
 * 前台「课件」：老师的目录页、放映页，和学生看的那几个。目录只给老师；学生只拿得到打开了「学生可看」的课件，
 * 没打开的和不存在一个样，直接敲地址也拿不到。设计见 docs/specs/2026-12-18-courseware-design.md 第 5、6、15 节。
 */
import { setCoursewareVisibilityRequestSchema, TEACHER_ROLES } from '@oj2/contract'
import { eq } from 'drizzle-orm'
import { Hono, type Context } from 'hono'

import { requireAuth, requireTeacher, type AppEnv } from '../auth/middleware'
import { db, schema } from '../db'
import { endpoints } from '../endpoint'
import { failure, parseBody } from '../http'
import { coursewarePath } from '../services/courseware'
import { listBooks, loadOutline, openSections, serializeItem } from '../services/courseware-outline'
import { queryInteger } from './helpers'

export const coursewareRoutes = new Hono<AppEnv>()
const route = endpoints(coursewareRoutes)

/** 地址里的那个课件。学生要的是没打开「学生可看」的，也回 null */
async function findCourseware(c: Context<AppEnv>) {
  const [row] = await db
    .select()
    .from(schema.courseware)
    .where(eq(schema.courseware.id, queryInteger(c.req.param('id'), 0, { min: 1 })))
    .limit(1)
  if (!row) return null
  return row.studentVisible || TEACHER_ROLES.includes(c.get('user')!.adminType) ? row : null
}

route('GET /courseware/books', requireTeacher, async (c, ok) => ok(await listBooks({ includeArchived: false })))

route('GET /courseware/books/:id', requireTeacher, async (c, ok) => {
  const outline = await loadOutline(queryInteger(c.req.param('id'), 0, { min: 1 }))
  // 归档的教材前台不显示（设计第 3 节），后台走 /admin/courseware-books/:id/outline
  if (!outline || outline.book.archived) return failure(c, 404, 'courseware-book-not-found', '这本教材不存在')
  return ok(outline)
})

route('GET /courseware/open', requireAuth, async (c, ok) => ok(await openSections()))

route('GET /courseware/items/:id', requireAuth, async (c, ok) => {
  const row = await findCourseware(c)
  if (!row) return failure(c, 404, 'courseware-not-found', '这个课件不存在，或者老师还没开放')
  return ok(serializeItem(row))
})

route('PUT /courseware/items/:id/visibility', requireTeacher, async (c, ok) => {
  const parsed = await parseBody(c, setCoursewareVisibilityRequestSchema)
  if (!parsed.success) return parsed.response
  // 不动 updatedAt：那是「文件、标题什么时候改的」，开关不算
  const [row] = await db
    .update(schema.courseware)
    .set(parsed.data)
    .where(eq(schema.courseware.id, queryInteger(c.req.param('id'), 0, { min: 1 })))
    .returning()
  if (!row) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
  return ok(serializeItem(row))
})

/**
 * 放映用的文件（降级之后的）。前端用 authFetch 取成 Blob，插好存储替身后交给不带 allow-same-origin 的
 * sandbox iframe（设计第 5 节）。课件文件**不放在 /public 下**，所以这里是唯一的出口：老师都能取，学生只能取「学生可看」的。
 *
 * - `ETag` 就是 sha256、`Cache-Control: private, no-cache`：第二次打开发条件请求，没变就回 304。
 * - 回 `application/octet-stream` + `attachment` + `nosniff`：这个地址本身不该被当成网页打开
 *   （真打开了也不带 token、拿不到），网页只在 Blob 里、沙箱里跑。
 * - 库里有记录、磁盘上没文件：在另一边上传的还没被 Syncthing 同步过来（设计 4.1），回 503 让前端提示稍后再试。
 */
route('GET /courseware/files/:id', requireAuth, async (c) => {
  const row = await findCourseware(c)
  if (!row) return failure(c, 404, 'courseware-not-found', '这个课件不存在，或者老师还没开放')
  const etag = `"${row.playSha256}"`
  const headers = {
    etag,
    'cache-control': 'private, no-cache',
    'x-content-type-options': 'nosniff',
  }
  const file = Bun.file(coursewarePath(row.playSha256))
  if (!(await file.exists())) return failure(c, 503, 'courseware-not-synced', '这个课件还没同步到这边，稍后再试')
  if (c.req.header('if-none-match') === etag) return new Response(null, { status: 304, headers })
  return new Response(file, {
    headers: { ...headers, 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="courseware.html"' },
  })
})
