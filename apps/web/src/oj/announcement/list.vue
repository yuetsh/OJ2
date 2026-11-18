<script setup lang="ts">
import { useThemeVars } from 'naive-ui'
import { getAnnouncement, getAnnouncementList } from 'oj/api'
import AdminLink from 'shared/components/AdminLink.vue'
import NotFound from 'shared/components/NotFound.vue'
import { useBreakpoints } from 'shared/composables/breakpoints'
import { useUserStore } from 'shared/store/user'
import { useMascotGuide } from 'shared/mascot/guide'
import { errorCode } from 'utils/api'
import { parseTime, zonedParts } from 'utils/functions'
import type { Announcement, AnnouncementListItem } from 'utils/types'

/**
 * 公告：左边列表、右边全文（画布「公告重设计」B 版）。
 * 列表不套框、按年份分组，一条一行「标题 + 几月几日」，置顶的单独排最上面、不进年份组；
 * 右边不铺灰底，正文限宽好读，底下「上一条 / 下一条」顺着列表的次序走。
 * 列表在电脑上钉在屏幕里、自己滚：公告一多就比一屏长，翻旧的时候全文不能跟着滑走。
 * 选中哪条写在地址的 ?id= 上，首页的公告卡片直接链到这里那一条。
 * 手机上放不下两栏：没带 id 只列表，带了 id 只全文、顶上一个「全部公告」回去。
 * 一共才二十几条（四年 24 条），一次拉全，不分页
 */
const LIMIT = 100

const theme = useThemeVars()
const isDark = useDark()
const route = useRoute()
const router = useRouter()
const userStore = useUserStore()
const { isDesktop } = useBreakpoints()

const announcements = ref<AnnouncementListItem[]>([])
const loaded = ref(false)

// 看板娘：只念叨一句，不给按钮
useMascotGuide(() => ({ situation: 'announcement' }))

onMounted(async () => {
  const res = await getAnnouncementList(0, LIMIT)
  announcements.value = res.results
  loaded.value = true
})

/** 置顶的单独一组；其余按发布那年分组（接口已经是置顶在前、新的在前） */
const pinned = computed(() => announcements.value.filter((it) => it.top))
const years = computed(() => {
  const groups: { year: number; items: AnnouncementListItem[] }[] = []
  for (const item of announcements.value) {
    if (item.top) continue
    const year = zonedParts(item.createTime)!.year
    const last = groups.at(-1)
    if (last?.year === year) last.items.push(item)
    else groups.push({ year, items: [item] })
  }
  return groups
})
/** 列表上从上到下的次序，「上一条 / 下一条」按它走 */
const ordered = computed(() => [...pinned.value, ...years.value.flatMap((g) => g.items)])

const queryId = computed(() => {
  const id = Number(route.query.id)
  return Number.isInteger(id) && id > 0 ? id : null
})

/** 桌面上没带 id 就看第一条（置顶的排最前）；手机上没带 id 就只看列表 */
const selectedId = computed(() => queryId.value ?? (isDesktop.value ? (ordered.value[0]?.id ?? null) : null))

const neighbours = computed(() => {
  const at = ordered.value.findIndex((it) => it.id === selectedId.value)
  if (at < 0) return { prev: null, next: null }
  return { prev: ordered.value[at - 1] ?? null, next: ordered.value[at + 1] ?? null }
})

function select(id: number) {
  router.replace({ query: { ...route.query, id } })
}

function backToList() {
  const { id: _, ...rest } = route.query
  router.replace({ query: rest })
}

const detail = ref<Announcement | null>(null)
const detailState = ref<'idle' | 'loading' | 'ok' | 'missing' | 'failed'>('idle')
let seq = 0

async function loadDetail(id: number | null) {
  const mine = ++seq
  if (id === null) {
    detail.value = null
    detailState.value = 'idle'
    return
  }
  detailState.value = 'loading'
  try {
    const res = await getAnnouncement(id)
    if (mine !== seq) return
    detail.value = res
    detailState.value = 'ok'
  } catch (err) {
    if (mine !== seq) return
    detail.value = null
    detailState.value = errorCode(err) === 'announcement-not-found' ? 'missing' : 'failed'
  }
}

watch(selectedId, loadDetail, { immediate: true })

/** 看长公告看到一半点了另一条（或点了底下的「下一条」），回到新那条的开头 */
const readerEl = useTemplateRef<HTMLElement>('reader')
watch(selectedId, async () => {
  await nextTick()
  const el = readerEl.value
  if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
})

/** 列表里的日期：已经按年份分组了，只写几月几日 */
function dayText(value: string) {
  return parseTime(value, 'M月D日')
}

/** 「2026年9月19日发布 · 9月23日改过」：同一天改的不写 */
function metaText(item: Announcement) {
  const created = parseTime(item.createTime, 'YYYY年M月D日')
  const updated = parseTime(item.lastUpdateTime, 'YYYY年M月D日')
  if (updated === created) return `${created}发布`
  const sameYear = zonedParts(item.lastUpdateTime)!.year === zonedParts(item.createTime)!.year
  return `${created}发布 · ${sameYear ? dayText(item.lastUpdateTime) : updated}改过`
}

/** 点正文里的图放大看：截图常常是整屏缩进正文栏的，字看不清 */
const zoomSrc = ref<string | null>(null)

function onContentClick(e: MouseEvent) {
  if (e.target instanceof HTMLImageElement) zoomSrc.value = e.target.src
}

onKeyStroke('Escape', () => {
  zoomSrc.value = null
})

const showList = computed(() => isDesktop.value || queryId.value === null)
const showReader = computed(() => isDesktop.value || queryId.value !== null)

/** 选中那条的底色和顶栏「当前页」一样 */
const tone = computed(() => ({
  activeBg: isDark.value ? 'rgba(99, 226, 183, 0.14)' : '#e7f5ed',
  activeText: isDark.value ? theme.value.primaryColor : theme.value.primaryColorPressed,
}))
</script>

<template>
  <div class="page oj-page">
    <n-empty v-if="loaded && !announcements.length" description="还没有公告" class="blank" />

    <div v-else class="layout">
      <aside v-if="showList" class="side">
        <div class="side-head">
          <h1>公告</h1>
          <AdminLink v-if="userStore.isSuperAdmin" to="/admin/announcement/create" size="small">发公告</AdminLink>
        </div>
        <nav class="list num">
          <button
            v-for="item in pinned"
            :key="item.id"
            type="button"
            class="item"
            :class="{ on: isDesktop && item.id === selectedId }"
            @click="select(item.id)"
          >
            <n-tag type="warning" size="small" :bordered="false">置顶</n-tag>
            <span class="item-title">{{ item.title }}</span>
          </button>
          <template v-for="group in years" :key="group.year">
            <div class="year">{{ group.year }}</div>
            <button
              v-for="item in group.items"
              :key="item.id"
              type="button"
              class="item"
              :class="{ on: isDesktop && item.id === selectedId }"
              @click="select(item.id)"
            >
              <span class="item-title">{{ item.title }}</span>
              <span class="item-date">{{ dayText(item.createTime) }}</span>
            </button>
          </template>
        </nav>
      </aside>

      <article v-if="showReader" ref="reader" class="reader">
        <a v-if="!isDesktop" class="back" @click="backToList">‹ 全部公告</a>
        <NotFound v-if="detailState === 'missing'" title="这条公告不存在" hint="可能已经撤下了" to="/announcement" to-label="看全部公告" />
        <NotFound v-else-if="detailState === 'failed'" icon="ph:wifi-slash" title="公告没拉下来">
          <n-button type="primary" @click="loadDetail(selectedId)">再试一次</n-button>
        </NotFound>
        <n-spin v-else :show="detailState === 'loading'">
          <template v-if="detail">
            <div class="meta num">
              <n-tag v-if="detail.top" type="warning" size="small" :bordered="false">置顶</n-tag>
              <n-tag :type="detail.tag === '更新' ? 'default' : 'info'" size="small" :bordered="false">{{ detail.tag || '公告' }}</n-tag>
              <span>{{ metaText(detail) }}</span>
              <template v-if="userStore.isSuperAdmin">
                <span class="grow"></span>
                <AdminLink :to="{ name: 'admin announcement edit', params: { announcementID: detail.id } }" size="small">编辑这条</AdminLink>
              </template>
            </div>
            <h2>{{ detail.title }}</h2>
            <div class="content" v-html="detail.content" @click="onContentClick"></div>
            <nav v-if="neighbours.prev || neighbours.next" class="pager">
              <button v-if="neighbours.prev" type="button" class="pn" @click="select(neighbours.prev.id)">
                <span class="pn-dir">‹ 上一条</span>
                <span class="pn-title">{{ neighbours.prev.title }}</span>
              </button>
              <span v-else class="pn-blank"></span>
              <button v-if="neighbours.next" type="button" class="pn pn-next" @click="select(neighbours.next.id)">
                <span class="pn-dir">下一条 ›</span>
                <span class="pn-title">{{ neighbours.next.title }}</span>
              </button>
              <span v-else class="pn-blank"></span>
            </nav>
          </template>
          <div v-else class="placeholder"></div>
        </n-spin>
      </article>
    </div>

    <Teleport to="body">
      <div v-if="zoomSrc" class="zoom" @click="zoomSrc = null">
        <img :src="zoomSrc" alt="" />
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.blank {
  margin-top: 60px;
}

.layout {
  display: flex;
  gap: 56px;
  align-items: flex-start;
}

.num {
  font-variant-numeric: tabular-nums;
}

.grow {
  flex-grow: 1;
}

/* 列表栏 */
.side {
  width: 300px;
  flex: none;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding-right: 20px;
  border-right: 1px solid v-bind('theme.dividerColor');
}

.side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 0 10px 12px;
}

h1 {
  margin: 0;
  font-size: 28px;
  line-height: 40px;
}

.list {
  display: flex;
  flex-direction: column;
}

.year {
  padding: 18px 12px 6px;
  font-size: 13px;
  font-weight: 600;
  color: v-bind('theme.textColor3');
}

.item {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: none;
  height: 42px;
  padding: 0 12px;
  border: 0;
  border-radius: 6px;
  background: none;
  font: inherit;
  font-size: var(--oj-fs-body);
  text-align: left;
  color: v-bind('theme.textColor1');
  cursor: pointer;
}

.item:hover {
  background: v-bind('theme.hoverColor');
}

.item.on {
  background: v-bind('tone.activeBg');
  color: v-bind('tone.activeText');
  font-weight: 600;
}

.item-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-date {
  flex: none;
  font-size: 13px;
  font-weight: 400;
  color: v-bind('theme.textColor3');
}

/* 全文栏 */
.reader {
  flex: 1 1 auto;
  min-width: 0;
  max-width: 720px;
  padding-top: 50px;
}

.back {
  display: inline-block;
  margin-bottom: 14px;
  font-size: var(--oj-fs-sec);
  color: v-bind('theme.primaryColor');
  cursor: pointer;
}

.meta {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 28px;
  font-size: var(--oj-fs-sec);
  color: v-bind('theme.textColor3');
}

h2 {
  margin: 10px 0 22px;
  font-size: 28px;
  line-height: 38px;
}

/* 正文是后台富文本编辑器存的 HTML，和题面一样 16px，别缩 */
.content {
  font-size: 16px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}

.content :deep(p) {
  margin: 0 0 8px;
}

/* 老编辑器把图的宽高写成了内联 style（width: 989px; height: 516px），
   宽度被 max-width 压窄、高度却还是原像素，图就扁了 —— 高度只能 !important 压过内联 */
.content :deep(img) {
  max-width: 100%;
  height: auto !important;
  border-radius: 6px;
  cursor: zoom-in;
}

.content :deep(a) {
  color: v-bind('theme.primaryColor');
}

.pager {
  display: flex;
  gap: 14px;
  margin-top: 32px;
}

.pn,
.pn-blank {
  flex: 1;
  min-width: 0;
}

.pn {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 18px;
  border: 1px solid v-bind('theme.dividerColor');
  border-radius: 8px;
  background: none;
  font: inherit;
  font-size: 15px;
  text-align: left;
  color: v-bind('theme.textColor1');
  cursor: pointer;
}

.pn:hover {
  border-color: v-bind('theme.primaryColor');
}

.pn-next {
  align-items: flex-end;
  text-align: right;
}

.pn-dir {
  font-size: 13px;
  color: v-bind('theme.textColor3');
}

.pn-title {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.zoom {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.8);
  cursor: zoom-out;
}

.zoom img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  background: #fff;
}

.placeholder {
  min-height: 240px;
}

/* 电脑上列表栏钉在屏幕里、自己滚，标题行不跟着滚走。
   高度按「没往下滚时刚好放进一屏」算：栏的上沿在顶栏（57）+ 内容区留白（16）之下，底下再留 16 */
@media (min-width: 769px) {
  .side {
    position: sticky;
    top: 16px;
    max-height: calc(100vh - 89px);
  }

  .list {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
}

@media (max-width: 768px) {
  .side {
    width: 100%;
    padding-right: 0;
    border-right: 0;
  }

  .item {
    height: 48px;
  }

  .reader {
    padding-top: 0;
  }

  h2 {
    font-size: 22px;
    line-height: 32px;
  }

  .pager {
    flex-direction: column;
    gap: 10px;
  }

  .pn-blank {
    display: none;
  }

  .pn-next {
    align-items: flex-start;
    text-align: left;
  }
}
</style>
