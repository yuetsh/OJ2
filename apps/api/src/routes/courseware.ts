/**
 * 前台「课件」：老师的目录页和放映页用。只给老师（设计第 2 节第 5 条），学生直接敲地址也拿不到。
 * 设计见 docs/specs/2026-12-18-courseware-design.md 第 5、6 节。
 */
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { requireTeacher, type AppEnv } from '../auth/middleware'
import { db, schema } from '../db'
import { endpoints } from '../endpoint'
import { failure } from '../http'
import { coursewarePath } from '../services/courseware'
import { listBooks, loadOutline } from '../services/courseware-outline'
import { queryInteger } from './helpers'

export const coursewareRoutes = new Hono<AppEnv>()
const route = endpoints(coursewareRoutes)

route('GET /courseware/books', requireTeacher, async (c, ok) => ok(await listBooks({ includeArchived: false })))

route('GET /courseware/books/:id', requireTeacher, async (c, ok) => {
  const outline = await loadOutline(queryInteger(c.req.param('id'), 0, { min: 1 }))
  // 归档的教材前台不显示（设计第 3 节），后台走 /admin/courseware-books/:id/outline
  if (!outline || outline.book.archived) return failure(c, 404, 'courseware-book-not-found', '这本教材不存在')
  return ok(outline)
})

route('GET /courseware/items/:id', requireTeacher, async (c, ok) => {
  const [row] = await db
    .select({ id: schema.courseware.id, title: schema.courseware.title, encoding: schema.courseware.encoding, compat: schema.courseware.compat })
    .from(schema.courseware)
    .where(eq(schema.courseware.id, queryInteger(c.req.param('id'), 0, { min: 1 })))
    .limit(1)
  if (!row) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
  return ok({ id: row.id, title: row.title, encoding: row.encoding, minChrome: row.compat.minChrome })
})

/**
 * 放映用的文件（降级之后的）。前端用 authFetch 取成 Blob，插好存储替身后交给不带 allow-same-origin 的
 * sandbox iframe（设计第 5 节）。课件文件**不放在 /public 下**，所以这里是唯一的出口，而且要老师身份。
 *
 * - `ETag` 就是 sha256、`Cache-Control: private, no-cache`：第二次打开发条件请求，没变就回 304。
 * - 回 `application/octet-stream` + `attachment` + `nosniff`：这个地址本身不该被当成网页打开
 *   （真打开了也不带 token、拿不到），网页只在 Blob 里、沙箱里跑。
 * - 库里有记录、磁盘上没文件：在另一边上传的还没被 Syncthing 同步过来（设计 4.1），回 503 让前端提示稍后再试。
 */
route('GET /courseware/files/:id', requireTeacher, async (c) => {
  const [row] = await db
    .select({ playSha256: schema.courseware.playSha256 })
    .from(schema.courseware)
    .where(eq(schema.courseware.id, queryInteger(c.req.param('id'), 0, { min: 1 })))
    .limit(1)
  if (!row) return failure(c, 404, 'courseware-not-found', '这个课件不存在')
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
