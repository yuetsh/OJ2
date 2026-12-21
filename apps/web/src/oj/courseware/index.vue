<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useThemeVars } from 'naive-ui'
import type { CoursewareBook, CoursewareItem, CoursewareOutline, CoursewareSection } from '@oj2/contract'
import { getCoursewareBooks, getCoursewareOutline } from 'oj/api'
import { errorMessage } from 'utils/api'
import { classLabel } from 'utils/classes'
import { STORAGE_KEY } from 'utils/constants'
import storage from 'utils/storage'
import AssignLessonModal from './components/AssignLessonModal.vue'

/**
 * 课件目录页（设计第 6 节）：顶上一排标签列出没归档的教材，默认打开这位老师上次看的那本；
 * 下面是章 → 节，每一节左右两栏（设计第 6 节，2026-12-21 改版）：
 * - 左：节名，底下是课件按钮，点了进放映页，默认不全屏（细栏上有全屏按钮）。课件名和节名一样时按钮只写「放映」，
 *   不一样才写课件名；一节挂了几个就竖着排几个。没课件写「课件待上传」。
 * - 右：节里挂了题的，一块浅底练习面板。头一行是题数、这一节最近发给过哪些班（第 12 节）和「布置」（第 11 节）；
 *   下面题目排成定宽的几列（点开在新标签看题面），题多也只占两三行。
 * 课件和题都没有的节整行标灰压成一行。
 */
const theme = useThemeVars()
const router = useRouter()

const books = ref<CoursewareBook[]>([])
const bookId = ref<number | null>(null)
const outline = ref<CoursewareOutline | null>(null)
const loading = ref(true)
const loadingOutline = ref(false)
const error = ref('')

async function loadOutline(id: number) {
  loadingOutline.value = true
  error.value = ''
  try {
    outline.value = await getCoursewareOutline(id)
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loadingOutline.value = false
  }
}

watch(bookId, (id) => {
  if (id === null) return
  storage.set(STORAGE_KEY.COURSEWARE_BOOK, id)
  void loadOutline(id)
})

/** 课件名和节名一样（绝大多数是这样）就不再写一遍 */
function itemLabel(item: CoursewareItem, section: CoursewareSection) {
  return item.title.trim() === section.title.trim() ? '放映' : item.title
}

function play(item: CoursewareItem, sectionId: number) {
  router.push({ name: 'courseware play', params: { coursewareID: item.id }, query: { book: bookId.value ?? undefined, section: sectionId } })
}

const assigning = ref<CoursewareSection | null>(null)
const showAssign = ref(false)
function assign(section: CoursewareSection) {
  assigning.value = section
  showAssign.value = true
}

onMounted(async () => {
  try {
    books.value = await getCoursewareBooks()
    const last = storage.get(STORAGE_KEY.COURSEWARE_BOOK)
    bookId.value = books.value.find((b) => b.id === last)?.id ?? books.value[0]?.id ?? null
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="oj-page coursewareCatalog">
    <h1 class="title">课件</h1>
    <n-spin v-if="loading" size="small" />
    <n-empty v-else-if="!books.length" description="还没有教材" />
    <template v-else>
      <n-tabs :value="bookId ?? undefined" type="line" animated @update:value="(v: number) => (bookId = v)">
        <n-tab v-for="book in books" :key="book.id" :name="book.id" :tab="book.name" />
      </n-tabs>
      <n-alert v-if="error" type="warning" :bordered="false" class="error">{{ error }}</n-alert>
      <n-spin v-else-if="loadingOutline && !outline" size="small" class="belowTabs" />
      <n-empty v-else-if="outline && !outline.chapters.length" description="这本教材还没有目录" class="belowTabs" />
      <div v-else-if="outline" class="chapters">
        <section v-for="chapter in outline.chapters" :key="chapter.id" class="chapter">
          <h2 class="chapterTitle">{{ chapter.title }}</h2>
          <div v-for="section in chapter.sections" :key="section.id" class="section" :class="{ empty: !section.items.length && !section.problems.length }">
            <div class="lesson">
              <div class="sectionTitle">{{ section.title }}</div>
              <div v-if="section.items.length" class="items">
                <button v-for="item in section.items" :key="item.id" class="item" :title="`放映：${item.title}`" @click="play(item, section.id)">
                  <Icon icon="ph:play-fill" width="12" class="playIcon" />
                  <span class="itemTitle">{{ itemLabel(item, section) }}</span>
                </button>
              </div>
              <span v-else class="pending">课件待上传</span>
            </div>
            <div v-if="section.problems.length" class="practice">
              <div class="practiceHead">
                <span class="practiceLabel">练习 {{ section.problems.length }} 道</span>
                <span v-if="section.assigned.length" class="assigned">
                  <Icon icon="ph:check-circle" width="14" class="assignedIcon" />
                  已发
                  <span v-for="a in section.assigned" :key="a.className" class="assignedClass">{{ classLabel(a.className) }} {{ a.day.slice(5) }}</span>
                </span>
                <n-button size="tiny" secondary type="primary" class="assignButton" @click="assign(section)">布置</n-button>
              </div>
              <ul class="problems">
                <li v-for="p in section.problems" :key="p.id">
                  <RouterLink
                    :to="{ name: 'problem', params: { problemID: p.displayId } }"
                    target="_blank"
                    class="problem"
                    :title="`${p.displayId} ${p.title}（新标签打开）`"
                  >
                    <span class="problemId">{{ p.displayId }}</span>
                    <span class="problemTitle">{{ p.title }}</span>
                  </RouterLink>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </div>
    </template>
    <AssignLessonModal
      v-if="assigning && outline"
      v-model:show="showAssign"
      :section="assigning"
      :book-language="outline.book.language"
      @sent="bookId !== null && loadOutline(bookId)"
    />
  </div>
</template>

<style scoped>
.title {
  margin: 0 0 var(--oj-gap);
  font-size: var(--oj-fs-title);
}

.error {
  margin-top: 12px;
}

.belowTabs {
  margin-top: 16px;
}

.chapters {
  display: flex;
  flex-direction: column;
  gap: 28px;
  margin-top: 20px;
}

.chapterTitle {
  margin: 0 0 4px;
  padding-bottom: 8px;
  border-bottom: 1px solid v-bind('theme.dividerColor');
  font-size: 17px;
}

/* 两列：左边「这一节讲什么」（节名 + 课件），右边「讲完练什么」（练习面板）。
   节名列定宽，所有节的练习面板左边缘对齐；面板吃满剩下的宽度，题目排成几列，
   八九道题也只占两三行，一本书不会被拉得很长 */
.section {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
  padding: 16px 4px;
  border-bottom: 1px solid v-bind('theme.dividerColor');
}

.lesson {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.sectionTitle {
  font-size: 15px;
  font-weight: 500;
  line-height: 1.5;
}

.pending {
  color: v-bind('theme.textColor3');
  font-size: 13px;
}

/* 课件和题都没有的节：压成一行灰字，不占地方 */
.section.empty {
  padding-top: 10px;
  padding-bottom: 10px;
}

.section.empty .lesson {
  flex-direction: row;
  align-items: baseline;
  gap: 12px;
}

.section.empty .sectionTitle {
  color: v-bind('theme.textColor3');
  font-weight: normal;
}

/* 一节几个课件就竖着排几个；课件名和节名一样时只写「放映」 */
.items {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 100%;
}

.item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 4px 14px 4px 5px;
  border: 1px solid v-bind('theme.borderColor');
  border-radius: 999px;
  background: v-bind('theme.cardColor');
  color: inherit;
  font: inherit;
  font-size: var(--oj-fs-sec);
  cursor: pointer;
  transition:
    border-color 0.15s,
    color 0.15s,
    background-color 0.15s;
}

.playIcon {
  flex: none;
  box-sizing: content-box;
  padding: 6px;
  border-radius: 50%;
  background: v-bind('theme.primaryColor');
  color: v-bind('theme.baseColor');
}

.itemTitle {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item:hover {
  border-color: v-bind('theme.primaryColorHover');
  color: v-bind('theme.primaryColor');
}

/* 练习面板：浅底，头一行「练习 N 道 · 已发给哪些班 · 布置」，下面题目横排折行 */
.practice {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px 12px;
  border-radius: var(--oj-radius);
  background: v-bind('theme.actionColor');
  font-size: var(--oj-fs-sec);
}

.practiceHead {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 22px;
}

.practiceLabel {
  flex: none;
  color: v-bind('theme.textColor2');
  font-weight: 500;
}

.assigned {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  min-width: 0;
  color: v-bind('theme.textColor3');
  font-size: 13px;
}

.assignedIcon {
  color: v-bind('theme.successColor');
}

.assignButton {
  flex: none;
  margin-left: auto;
}

/* 定宽多列网格：题号一列列对齐，比顺着折行好扫 */
.problems {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 4px 20px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.problems li {
  min-width: 0;
}

.problem {
  display: flex;
  gap: 6px;
  min-width: 0;
  color: v-bind('theme.textColor1');
  text-decoration: none;
}

.problemId {
  flex: none;
  min-width: 2.6em;
  color: v-bind('theme.textColor3');
  font-variant-numeric: tabular-nums;
}

.problemTitle {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.problem:hover,
.problem:hover .problemId {
  color: v-bind('theme.primaryColor');
}

@media (max-width: 900px) {
  .section {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }
}
</style>
