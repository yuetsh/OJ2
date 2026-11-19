import { createAnnouncementRequestSchema, updateAnnouncementRequestSchema, type AdminAnnouncement, type AdminAnnouncementListItem } from '@oj2/contract'
import { count, desc, eq } from 'drizzle-orm'
import { Hono } from 'hono'

import { requireSuperAdmin, type AppEnv } from '../../auth/middleware'
import { db, schema } from '../../db'
import { endpoints } from '../../endpoint'
import { failure, parseBody } from '../../http'
import { queryInteger } from '../helpers'
import { sampleUser } from '../../services/users'

export const adminAnnouncementRoutes = new Hono<AppEnv>()
const route = endpoints(adminAnnouncementRoutes, '/admin')

function serialize(row: { announcement: typeof schema.announcement.$inferSelect; user: typeof schema.user.$inferSelect; realName: string | null }) {
  return {
    id: row.announcement.id,
    title: row.announcement.title,
    tag: row.announcement.tag,
    content: row.announcement.content,
    visible: row.announcement.visible,
    top: row.announcement.top,
    createdBy: sampleUser(row.user, row.realName),
    createTime: row.announcement.createTime,
    lastUpdateTime: row.announcement.lastUpdateTime,
  } satisfies AdminAnnouncement
}

function selectOne(id: number) {
  return db
    .select({
      announcement: schema.announcement,
      user: schema.user,
      realName: schema.userProfile.realName,
    })
    .from(schema.announcement)
    .innerJoin(schema.user, eq(schema.announcement.createdById, schema.user.id))
    .leftJoin(schema.userProfile, eq(schema.userProfile.userId, schema.user.id))
    .where(eq(schema.announcement.id, id))
    .limit(1)
}

route('GET /admin/announcements', requireSuperAdmin, async (c, ok) => {
  const limit = queryInteger(c.req.query('limit'), 10, { min: 1, max: 250 })
  const offset = queryInteger(c.req.query('offset'), 0, { min: 0 })
  const [totalRows, rows] = await Promise.all([
    db.select({ value: count() }).from(schema.announcement),
    db
      .select({
        // 不查 content：正文是 8MB 上限的富文本，列表页只显示标题
        id: schema.announcement.id,
        title: schema.announcement.title,
        tag: schema.announcement.tag,
        visible: schema.announcement.visible,
        top: schema.announcement.top,
        createTime: schema.announcement.createTime,
        lastUpdateTime: schema.announcement.lastUpdateTime,
        user: schema.user,
        realName: schema.userProfile.realName,
      })
      .from(schema.announcement)
      .innerJoin(schema.user, eq(schema.announcement.createdById, schema.user.id))
      .leftJoin(schema.userProfile, eq(schema.userProfile.userId, schema.user.id))
      // 置顶的在最前，和学生在首页看到的顺序一样
      .orderBy(desc(schema.announcement.top), desc(schema.announcement.createTime))
      .limit(limit)
      .offset(offset),
  ])
  return ok({
    // 原来这里靠 Zod 的 parse 剥掉 content；出参改成 satisfies 之后没人剥了，列表把每条全文都发了下去
    results: rows.map(
      (row) =>
        ({
          id: row.id,
          title: row.title,
          tag: row.tag,
          visible: row.visible,
          top: row.top,
          createdBy: sampleUser(row.user, row.realName),
          createTime: row.createTime,
          lastUpdateTime: row.lastUpdateTime,
        }) satisfies AdminAnnouncementListItem,
    ),
    total: totalRows[0]?.value ?? 0,
  })
})

route('POST /admin/announcements', requireSuperAdmin, async (c, ok) => {
  const parsed = await parseBody(c, createAnnouncementRequestSchema)
  if (!parsed.success) return parsed.response
  const now = new Date().toISOString()
  const [created] = await db
    .insert(schema.announcement)
    .values({
      ...parsed.data,
      createTime: now,
      lastUpdateTime: now,
      createdById: c.get('user')!.id,
    })
    .returning({ id: schema.announcement.id })
  const [row] = await selectOne(created!.id)
  return ok(serialize(row!), 201)
})

route('GET /admin/announcements/:id', requireSuperAdmin, async (c, ok) => {
  const [row] = await selectOne(queryInteger(c.req.param('id'), 0, { min: 1 }))
  if (!row) return failure(c, 404, 'announcement-not-found', 'Announcement does not exist')
  return ok(serialize(row))
})

route('PUT /admin/announcements/:id', requireSuperAdmin, async (c, ok) => {
  const id = queryInteger(c.req.param('id'), 0, { min: 1 })
  const parsed = await parseBody(c, updateAnnouncementRequestSchema)
  if (!parsed.success) return parsed.response
  const updated = await db
    .update(schema.announcement)
    .set({ ...parsed.data, lastUpdateTime: new Date().toISOString() })
    .where(eq(schema.announcement.id, id))
    .returning({ id: schema.announcement.id })
  if (updated.length === 0) {
    return failure(c, 404, 'announcement-not-found', 'Announcement does not exist')
  }
  const [row] = await selectOne(id)
  return ok(serialize(row!))
})

route('DELETE /admin/announcements/:id', requireSuperAdmin, async (c, ok) => {
  // 旧后端删不存在的公告也返回成功（filter().delete() 不报错）。这里改成 404：
  // 后台是人手点删除，静默成功会让人以为删掉了，刷新后它还在。
  const deleted = await db
    .delete(schema.announcement)
    .where(eq(schema.announcement.id, queryInteger(c.req.param('id'), 0, { min: 1 })))
    .returning({ id: schema.announcement.id })
  if (deleted.length === 0) {
    return failure(c, 404, 'announcement-not-found', 'Announcement does not exist')
  }
  return ok(null)
})
