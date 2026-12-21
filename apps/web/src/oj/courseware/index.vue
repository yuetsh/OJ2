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
 * 下面是章 → 节，每一节排成对齐的三列：节名 | 课件 | 练习（设计第 6 节）。
 * - 课件：带播放图标的按钮，点了进放映页，默认不全屏（细栏上有全屏按钮）；空节写「待上传」、整行标灰。
 * - 练习：节里挂了题的，右边一块浅底面板，题目一行一道（点开在新标签看题面）、「布置」直接发成课堂任务（第 11 节），
 *   底下写着这一节最近发给过哪些班（第 12 节）。和课件分在两列，不再挤在一堆（2026-12-21 改版）。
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
          <div v-for="section in chapter.sections" :key="section.id" class="section" :class="{ empty: !section.items.length }">
            <div class="sectionTitle">{{ section.title }}</div>
            <div class="items">
              <button v-for="item in section.items" :key="item.id" class="item" :title="`放映：${item.title}`" @click="play(item, section.id)">
                <Icon icon="ph:play-fill" width="14" class="playIcon" />
                <span class="itemTitle">{{ item.title }}</span>
              </button>
              <span v-if="!section.items.length" class="pending">待上传</span>
            </div>
            <div v-if="section.problems.length" class="practice">
              <div class="practiceHead">
                <span class="practiceLabel">练习 · {{ section.problems.length }} 道</span>
                <n-button size="tiny" secondary type="primary" @click="assign(section)">布置</n-button>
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
              <div v-if="section.assigned.length" class="assigned">
                <span class="assignedLabel">已发</span>
                <span v-for="a in section.assigned" :key="a.className" class="assignedClass">{{ classLabel(a.className) }} {{ a.day.slice(5) }}</span>
              </div>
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

/* 三列对齐：节名 | 课件 | 练习。每一节都排在同样的位置上，课件和题目不再挤在一堆 */
.section {
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr) 340px;
  gap: 16px;
  align-items: start;
  padding: 14px 4px;
  border-bottom: 1px solid v-bind('theme.dividerColor');
}

.sectionTitle {
  padding-top: 6px;
  font-weight: 500;
}

.section.empty {
  padding-top: 8px;
  padding-bottom: 8px;
}

.section.empty .sectionTitle {
  padding-top: 0;
  color: v-bind('theme.textColor3');
  font-weight: normal;
}

.pending {
  color: v-bind('theme.textColor3');
  font-size: var(--oj-fs-sec);
}

.items {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  padding: 6px 14px 6px 8px;
  border: 1px solid v-bind('theme.borderColor');
  border-radius: var(--oj-radius);
  background: v-bind('theme.cardColor');
  color: inherit;
  font: inherit;
  cursor: pointer;
  transition:
    border-color 0.15s,
    color 0.15s;
}

.playIcon {
  flex: none;
  box-sizing: content-box;
  padding: 5px;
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

/* 练习是讲完之后的事，收在一块浅底的面板里，和课件分开 */
.practice {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 12px 10px;
  border-radius: var(--oj-radius);
  background: v-bind('theme.actionColor');
  font-size: var(--oj-fs-sec);
}

.practiceHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.practiceLabel {
  color: v-bind('theme.textColor2');
  font-weight: 500;
}

.problems {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.problem {
  display: flex;
  gap: 8px;
  min-width: 0;
  color: v-bind('theme.textColor2');
  text-decoration: none;
}

.problemId {
  flex: none;
  min-width: 3em;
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

.assigned {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  padding-top: 6px;
  border-top: 1px dashed v-bind('theme.dividerColor');
  color: v-bind('theme.textColor3');
  font-size: 13px;
}

.assignedLabel {
  color: v-bind('theme.successColor');
}

@media (max-width: 900px) {
  .section {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
  .sectionTitle {
    padding-top: 0;
  }
}
</style>
