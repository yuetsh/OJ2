<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useThemeVars } from 'naive-ui'
import type { CoursewareBook, CoursewareChapter, CoursewareItem, CoursewareOutline, CoursewareSection } from '@oj2/contract'
import { getCoursewareBooks, getCoursewareOutline } from 'oj/api'
import { errorMessage } from 'utils/api'
import { classLabel } from 'utils/classes'
import { STORAGE_KEY } from 'utils/constants'
import storage from 'utils/storage'
import { splitTitle as splitTutorial, tutorialPath } from 'oj/learn/utils'
import AssignLessonModal from './components/AssignLessonModal.vue'
import VisibleSwitch from './components/VisibleSwitch.vue'

/**
 * 课件目录页（设计第 6 节，2026-12-22 重新设计）。老师进来就是找今天要讲的那一节，所以：
 * - 左边是章的导航，右边只列选中那一章的节，一本书再厚也不用往下翻。
 *   进来停在上次打开过课件的那一章（每本教材各记各的），那一节标「上次打开」。
 * - 一节一块：节名是主角，底下是练习题（点开在新标签看题面）和最近发给过哪些班（第 12 节）。
 *   能点的动作全在右边同一列：「打开课件」和「布置练习」（第 11 节）。
 * - 一节挂了几个课件、或者课件名和节名不一样时，在节名底下按课件名各列一行，各有各的「打开」。
 * - 每个课件有个「学生可看」的开关，讲完课打开；节对应的自学课列在练习题下面（第 15 节）。
 * - 课件、题、自学课都没有的节压成一行灰字。
 */
const theme = useThemeVars()
const router = useRouter()

const books = ref<CoursewareBook[]>([])
const bookId = ref<number | null>(null)
const outline = ref<CoursewareOutline | null>(null)
const chapterId = ref<number | null>(null)
const loading = ref(true)
const loadingOutline = ref(false)
const error = ref('')

const bookOptions = computed(() => books.value.map((b) => ({ label: b.name, value: b.id })))
const chapter = computed(() => outline.value?.chapters.find((c) => c.id === chapterId.value) ?? null)

/** 每本教材上次打开课件的那一节 */
const lastSections = ref<Record<string, number>>(storage.get(STORAGE_KEY.COURSEWARE_SECTION) ?? {})
const lastSectionId = computed(() => (outline.value ? (lastSections.value[outline.value.book.id] ?? null) : null))

const isBlank = (s: CoursewareSection) => !s.items.length && !s.problems.length && !s.tutorials.length

/** 上次打开过的那一章；没有就第一个有课件的章，再没有就第一章 */
function defaultChapter(chapters: CoursewareChapter[]) {
  const last = chapters.find((c) => c.sections.some((s) => s.id === lastSectionId.value))
  return (last ?? chapters.find((c) => c.sections.some((s) => s.items.length)) ?? chapters[0])?.id ?? null
}

async function loadOutline(id: number) {
  loadingOutline.value = true
  error.value = ''
  try {
    const found = await getCoursewareOutline(id)
    // 换教材换得快，先发的那次可能后回来
    if (bookId.value !== id) return
    outline.value = found
    // 布置完重新拉目录时章还在，停在原地
    if (!chapter.value) chapterId.value = defaultChapter(found.chapters)
  } catch (err) {
    if (bookId.value === id) error.value = errorMessage(err)
  } finally {
    if (bookId.value === id) loadingOutline.value = false
  }
}

watch(bookId, (id) => {
  if (id === null) return
  storage.set(STORAGE_KEY.COURSEWARE_BOOK, id)
  void loadOutline(id)
})

/** 「3.1 生活中的编码」拆成节号和名字；没有节号的整个当名字 */
function splitTitle(title: string) {
  const m = /^(\d+(?:\.\d+)+)\s*(.+)$/.exec(title.trim())
  return m ? { no: m[1]!, name: m[2]! } : { no: '', name: title }
}

/** 只有一个课件、名字又和节名一样（绝大多数是这样）：不再写一遍名字，按钮放到右边那一列 */
function soleItem(section: CoursewareSection) {
  const [first, ...rest] = section.items
  return first && !rest.length && first.title.trim() === section.title.trim() ? first : null
}

function open(item: CoursewareItem, sectionId: number) {
  if (bookId.value !== null) {
    lastSections.value = { ...lastSections.value, [bookId.value]: sectionId }
    storage.set(STORAGE_KEY.COURSEWARE_SECTION, lastSections.value)
  }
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
    <header class="head">
      <h1 class="title">课件</h1>
      <n-select v-if="books.length > 1" v-model:value="bookId" :options="bookOptions" aria-label="教材" class="bookSelect" />
      <span v-else-if="books[0]" class="bookName">{{ books[0].name }}</span>
    </header>
    <n-spin v-if="loading" size="small" />
    <n-alert v-else-if="error" type="warning" :bordered="false">{{ error }}</n-alert>
    <n-empty v-else-if="!books.length" description="还没有教材" />
    <n-spin v-else-if="loadingOutline && outline?.book.id !== bookId" size="small" />
    <n-empty v-else-if="outline && !outline.chapters.length" description="这本教材还没有目录" />
    <div v-else-if="outline" class="body">
      <nav class="chapters" aria-label="章">
        <button
          v-for="c in outline.chapters"
          :key="c.id"
          class="chapterButton"
          :class="{ active: c.id === chapterId, blank: c.sections.every(isBlank) }"
          :aria-current="c.id === chapterId ? 'true' : undefined"
          @click="chapterId = c.id"
        >
          {{ c.title }}
        </button>
      </nav>
      <main v-if="chapter" class="lessons">
        <n-empty v-if="!chapter.sections.length" description="这一章还没有节" class="noSection" />
        <template v-for="section in chapter.sections" :key="section.id">
          <div v-if="isBlank(section)" class="lesson blank">
            <h2 class="lessonTitle">
              <span v-if="splitTitle(section.title).no" class="lessonNo">{{ splitTitle(section.title).no }}</span>
              {{ splitTitle(section.title).name }}
            </h2>
            <span class="hint">还没有课件</span>
          </div>
          <article v-else class="lesson">
            <div class="row">
              <h2 class="lessonTitle">
                <span v-if="splitTitle(section.title).no" class="lessonNo">{{ splitTitle(section.title).no }}</span>
                {{ splitTitle(section.title).name }}
                <span v-if="section.id === lastSectionId" class="last">上次打开</span>
              </h2>
              <span v-if="soleItem(section)" class="open">
                <VisibleSwitch
                  :id="soleItem(section)!.id"
                  :title="soleItem(section)!.title"
                  :visible="soleItem(section)!.studentVisible"
                  @change="(v) => (section.items[0]!.studentVisible = v)"
                />
                <n-button type="primary" class="action" @click="open(soleItem(section)!, section.id)">打开课件</n-button>
              </span>
              <span v-else-if="!section.items.length" class="hint">还没有课件</span>
            </div>
            <template v-if="!soleItem(section)">
              <div v-for="item in section.items" :key="item.id" class="row">
                <span class="itemTitle">{{ item.title }}</span>
                <span class="open">
                  <VisibleSwitch :id="item.id" :title="item.title" :visible="item.studentVisible" @change="(v) => (item.studentVisible = v)" />
                  <n-button type="primary" class="action" :aria-label="`打开课件：${item.title}`" @click="open(item, section.id)">打开课件</n-button>
                </span>
              </div>
            </template>
            <div v-if="section.problems.length" class="row practice">
              <div class="practiceMain">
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
                  <Icon icon="ph:check-circle" width="15" class="assignedIcon" />
                  已布置
                  <span v-for="a in section.assigned" :key="a.className" class="assignedClass">{{ classLabel(a.className) }} {{ a.day.slice(5) }}</span>
                </div>
              </div>
              <n-button class="action" @click="assign(section)">布置练习</n-button>
            </div>
            <div v-if="section.tutorials.length" class="tutorials">
              <span class="tutorialsLabel">自学</span>
              <RouterLink v-for="t in section.tutorials" :key="t.id" :to="tutorialPath(t.type, t.step)" target="_blank" class="tutorial" :title="t.title">
                第 {{ t.step }} 课 {{ splitTutorial(t.title).kp }}
              </RouterLink>
            </div>
          </article>
        </template>
      </main>
    </div>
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
.head {
  display: flex;
  align-items: center;
  gap: 16px;
  min-height: var(--oj-ctrl-h);
  margin-bottom: var(--oj-gap);
}

.title {
  margin: 0;
  font-size: var(--oj-fs-title);
}

.bookSelect {
  width: 240px;
}

.bookName {
  padding-top: 4px;
  color: v-bind('theme.textColor3');
  font-size: var(--oj-fs-body);
}

.body {
  display: grid;
  grid-template-columns: 256px minmax(0, 1fr);
  gap: 32px;
  align-items: start;
}

.chapters {
  position: sticky;
  top: 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.chapterButton {
  padding: 10px 14px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: v-bind('theme.textColor2');
  font: inherit;
  font-size: var(--oj-fs-body);
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
}

.chapterButton:hover {
  background: v-bind('theme.hoverColor');
}

.chapterButton:focus-visible {
  outline: 2px solid v-bind('theme.primaryColor');
  outline-offset: -2px;
}

.chapterButton.blank {
  color: v-bind('theme.textColor3');
}

.chapterButton.active {
  background: v-bind('theme.actionColor');
  color: v-bind('theme.primaryColor');
  font-weight: 600;
}

/* 一章的节连成一整块，节和节之间一条线 */
.lessons {
  border: 1px solid v-bind('theme.borderColor');
  border-radius: var(--oj-radius);
  background: v-bind('theme.cardColor');
}

.noSection {
  padding: 40px 0;
}

.lesson {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 20px var(--oj-pad-x);
}

.lesson + .lesson {
  border-top: 1px solid v-bind('theme.dividerColor');
}

/* 左边内容、右边动作：所有「打开课件」「布置练习」上下对成一列 */
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  min-height: 34px;
}

.action {
  flex: none;
  width: 96px;
}

.open {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 16px;
}

.tutorials {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  font-size: var(--oj-fs-sec);
}

.tutorialsLabel {
  color: v-bind('theme.textColor3');
}

.tutorial {
  color: v-bind('theme.textColor2');
  text-decoration: none;
}

.tutorial:hover {
  color: v-bind('theme.primaryColor');
}

.lessonTitle {
  min-width: 0;
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.5;
}

.lessonNo {
  margin-right: 8px;
  color: v-bind('theme.primaryColor');
  font-variant-numeric: tabular-nums;
}

.last {
  margin-left: 10px;
  color: v-bind('theme.textColor3');
  font-size: var(--oj-fs-meta);
  font-weight: normal;
  white-space: nowrap;
}

.hint {
  flex: none;
  color: v-bind('theme.textColor3');
  font-size: var(--oj-fs-meta);
}

/* 课件和题都没有的节：压成一行灰字 */
.lesson.blank {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding-top: 12px;
  padding-bottom: 12px;
}

.lesson.blank .lessonTitle {
  color: v-bind('theme.textColor3');
  font-size: var(--oj-fs-body);
  font-weight: normal;
}

.lesson.blank .lessonNo {
  color: inherit;
}

.itemTitle {
  min-width: 0;
  font-size: var(--oj-fs-body);
}

.practice {
  align-items: flex-start;
}

.practiceMain {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding-top: 5px;
}

/* 定宽多列网格：题号一列列对齐，比顺着折行好扫 */
.problems {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 6px 20px;
  margin: 0;
  padding: 0;
  font-size: var(--oj-fs-sec);
  list-style: none;
}

.problems li {
  min-width: 0;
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

.assigned {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  color: v-bind('theme.textColor3');
  font-size: var(--oj-fs-meta);
}

.assignedIcon {
  color: v-bind('theme.successColor');
}

/* 窄屏：章的导航横过来，左右滑 */
@media (max-width: 900px) {
  .body {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }

  .chapters {
    position: static;
    flex-direction: row;
    overflow-x: auto;
  }

  .chapterButton {
    flex: none;
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lesson {
    padding: 16px;
  }

  .row {
    gap: 12px;
  }

  .open {
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
  }
}
</style>
