<script setup lang="ts">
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
 * 下面是章 → 节，有课件的节列出课件标题，空节标灰写「待上传」。点课件直接全屏放映。
 * 节里挂了题的，课件底下列出题目（点开在新标签看题面）和「布置」，不放课件也能直接发成课堂任务（设计第 11 节），
 * 后面写着这一节最近发给过哪些班（第 12 节）。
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

/**
 * 全屏要在这一下点击里请求：到了放映页再请求，用户手势已经过期，浏览器会拒掉。
 * 拒了也照样放（不是每台电脑都允许），细栏上还有全屏按钮。
 */
function play(item: CoursewareItem, sectionId: number) {
  document.documentElement.requestFullscreen?.().catch(() => {})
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
      <n-spin v-else-if="loadingOutline && !outline" size="small" />
      <n-empty v-else-if="outline && !outline.chapters.length" description="这本教材还没有目录" />
      <div v-else-if="outline" class="chapters">
        <section v-for="chapter in outline.chapters" :key="chapter.id" class="chapter">
          <h2 class="chapterTitle">{{ chapter.title }}</h2>
          <div v-for="section in chapter.sections" :key="section.id" class="section" :class="{ empty: !section.items.length }">
            <div class="sectionTitle">{{ section.title }}</div>
            <div class="sectionBody">
              <div v-if="section.items.length" class="items">
                <button v-for="item in section.items" :key="item.id" class="item" @click="play(item, section.id)">{{ item.title }}</button>
              </div>
              <span v-else class="pending">待上传</span>
              <div v-if="section.problems.length" class="problems">
                <RouterLink
                  v-for="p in section.problems"
                  :key="p.id"
                  :to="{ name: 'problem', params: { problemID: p.displayId } }"
                  target="_blank"
                  class="problem"
                  :title="p.title"
                >
                  {{ p.displayId }} {{ p.title }}
                </RouterLink>
                <n-button size="tiny" secondary type="primary" @click="assign(section)">布置</n-button>
                <span v-if="section.assigned.length" class="assigned">
                  已发
                  <span v-for="a in section.assigned" :key="a.className" class="assignedClass">{{ classLabel(a.className) }} {{ a.day.slice(5) }}</span>
                </span>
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

.chapters {
  display: flex;
  flex-direction: column;
  gap: 20px;
  margin-top: 16px;
}

.chapterTitle {
  margin: 0 0 8px;
  font-size: 17px;
}

.section {
  display: flex;
  align-items: baseline;
  gap: 16px;
  padding: 10px 14px;
  border-bottom: 1px solid v-bind('theme.dividerColor');
}

.sectionTitle {
  flex: 0 0 260px;
  min-width: 0;
}

.sectionBody {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.section.empty .sectionTitle,
.pending {
  color: v-bind('theme.textColor3');
}

.pending {
  font-size: var(--oj-fs-sec);
}

.items {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.item {
  padding: 4px 12px;
  border: 1px solid v-bind('theme.borderColor');
  border-radius: var(--oj-radius);
  background: v-bind('theme.cardColor');
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.item:hover {
  border-color: v-bind('theme.primaryColorHover');
  color: v-bind('theme.primaryColor');
}

.problems {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
  font-size: var(--oj-fs-sec);
}

.problem {
  max-width: 220px;
  overflow: hidden;
  color: v-bind('theme.textColor2');
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.assigned {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  color: v-bind('theme.textColor3');
}

.problem:hover {
  color: v-bind('theme.primaryColor');
}

@media (max-width: 700px) {
  .section {
    flex-direction: column;
    gap: 6px;
  }
  .sectionTitle {
    flex: none;
  }
}
</style>
