<script setup lang="ts">
import { Icon } from '@iconify/vue'
import type { CoursewareItem, CoursewareOutline } from '@oj2/contract'
import { getCoursewareItem, getCoursewareOutline } from 'oj/api'
import { useUserStore } from 'shared/store/user'
import { errorMessage } from 'utils/api'
import AssignLessonModal from './components/AssignLessonModal.vue'
import CoursewareStage from './components/CoursewareStage.vue'
import { browserTooOld } from './stage'

/**
 * 放映页（设计第 6 节）：整屏放课件，左边一条细栏：返回目录、这一节里的上一个 / 下一个、布置本节题目（第 11 节）、全屏。按 Esc 回目录。
 *
 * - 从目录点进来时带着 `book` 和 `section`，用来算上一个 / 下一个；后台预览、学生从自学里打开时没有，就只放这一个。
 * - 进来默认不全屏，要全屏点细栏上的按钮（这一下就是用户手势，浏览器会放行）。
 * - 焦点在课件里时按键进不到外壳（跨源的 iframe），Esc 只在点过细栏之后才管用；第一下 Esc 是浏览器自己退出全屏。
 */
const props = defineProps<{ coursewareID: string }>()

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()

const item = ref<CoursewareItem | null>(null)
const outline = ref<CoursewareOutline | null>(null)
const error = ref('')
const isFullscreen = ref(!!document.fullscreenElement)

// 目录只有老师拿得到。老师把地址发给学生时会带着 book，学生那边当没有
const bookId = computed(() => (userStore.isTeacherOrAbove && Number(route.query.book)) || null)
const sectionId = computed(() => Number(route.query.section) || null)
/** 后台预览、自学里打开时带着 from，回那里；只认站内路径。没带的老师回目录、学生回自学 */
const backTarget = computed(() => {
  const from = route.query.from
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : { name: userStore.isTeacherOrAbove ? 'coursewares' : 'learn' }
})

const section = computed(() => {
  for (const chapter of outline.value?.chapters ?? []) {
    const found = chapter.sections.find((s) => s.id === sectionId.value)
    if (found) return found
  }
  return null
})
const index = computed(() => section.value?.items.findIndex((i) => i.id === Number(props.coursewareID)) ?? -1)
const prev = computed(() => (section.value && index.value > 0 ? section.value.items[index.value - 1]! : null))
const next = computed(() => (section.value && index.value >= 0 ? (section.value.items[index.value + 1] ?? null) : null))
const showAssign = ref(false)
const tooOld = computed(() => browserTooOld(item.value?.minChrome ?? null))

async function load() {
  error.value = ''
  const id = Number(props.coursewareID)
  try {
    const [found, book] = await Promise.all([getCoursewareItem(id), bookId.value && !outline.value ? getCoursewareOutline(bookId.value) : null])
    item.value = found
    if (book) outline.value = book
  } catch (err) {
    error.value = errorMessage(err)
  }
}

/** 发完课堂任务重新拉一遍目录：弹框里「这个班已经发过」要跟着变 */
async function reloadOutline() {
  if (!bookId.value) return
  outline.value = await getCoursewareOutline(bookId.value).catch(() => outline.value)
}

function go(target: CoursewareItem | null) {
  if (!target) return
  router.replace({ name: 'courseware play', params: { coursewareID: target.id }, query: route.query })
}

function back() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  router.push(backTarget.value)
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else document.documentElement.requestFullscreen().catch(() => {})
}

function onKey(event: KeyboardEvent) {
  // 弹框开着时 Esc 是关弹框。监听挂在捕获阶段：弹框自己在冒泡阶段收到 Esc 就把 showAssign 置成 false，
  // 挂在冒泡阶段的话这里读到的已经是关上的，会连带着回了目录
  if (event.key === 'Escape' && !document.fullscreenElement && !showAssign.value) back()
}

useEventListener(document, 'fullscreenchange', () => (isFullscreen.value = !!document.fullscreenElement))
useEventListener(window, 'keydown', onKey, { capture: true })
watch(() => props.coursewareID, load, { immediate: true })
onBeforeUnmount(() => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
})
</script>

<template>
  <div class="player">
    <nav class="rail">
      <button class="railButton" title="返回（Esc）" @click="back">
        <Icon icon="ph:arrow-left" width="22" />
      </button>
      <template v-if="section">
        <button class="railButton" :disabled="!prev" :title="prev ? `上一个：${prev.title}` : '已经是这一节的第一个'" @click="go(prev)">
          <Icon icon="ph:caret-up" width="22" />
        </button>
        <span class="position">{{ index + 1 }}/{{ section.items.length }}</span>
        <button class="railButton" :disabled="!next" :title="next ? `下一个：${next.title}` : '已经是这一节的最后一个'" @click="go(next)">
          <Icon icon="ph:caret-down" width="22" />
        </button>
      </template>
      <button v-if="section?.problems.length" class="railButton assign" :title="`布置本节题目（${section.problems.length} 道）`" @click="showAssign = true">
        <Icon icon="ph:list-checks" width="22" />
        <span class="badge">{{ section.problems.length }}</span>
      </button>
      <div class="spacer" />
      <n-popover v-if="tooOld" placement="right" trigger="hover" :z-index="3100">
        <template #trigger>
          <span class="railButton warning" aria-label="浏览器较旧">
            <Icon icon="ph:warning" width="22" />
          </span>
        </template>
        这台电脑的浏览器较旧，这份课件可能显示不正常（要 Chrome {{ item?.minChrome }} 以上）
      </n-popover>
      <button class="railButton" :title="isFullscreen ? '退出全屏' : '全屏'" @click="toggleFullscreen">
        <Icon :icon="isFullscreen ? 'ph:corners-in' : 'ph:corners-out'" width="22" />
      </button>
    </nav>
    <main class="screen">
      <CoursewareStage v-if="item" :id="item.id" :encoding="item.encoding" />
      <div v-else-if="error" class="state">
        <n-result status="warning" title="课件打不开" :description="error">
          <template #footer>
            <n-button @click="back">返回</n-button>
          </template>
        </n-result>
      </div>
      <div v-else class="state"><n-spin size="large" /></div>
    </main>
    <AssignLessonModal v-if="section && outline" v-model:show="showAssign" :section="section" :book-language="outline.book.language" @sent="reloadOutline" />
  </div>
</template>

<style scoped>
/* 盖住整个页面（顶栏在下面），不另起一套布局 */
.player {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  background: #1f2329;
}
.rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 44px;
  padding: 8px 0;
  color: #c9cdd4;
}
.railButton {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.railButton:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}
.railButton:disabled {
  opacity: 0.3;
  cursor: default;
}
.railButton.assign {
  position: relative;
  margin-top: 8px;
}
.badge {
  position: absolute;
  top: 1px;
  right: 1px;
  min-width: 15px;
  padding: 0 3px;
  border-radius: 8px;
  background: #18a058;
  color: #fff;
  font-size: 10px;
  line-height: 15px;
}
.railButton.warning {
  color: #f0a020;
  cursor: help;
}
.position {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}
.spacer {
  flex: 1;
}
.screen {
  flex: 1;
  min-width: 0;
  background: #fff;
}
.state {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}
</style>
