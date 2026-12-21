<script setup lang="ts">
import { Icon } from '@iconify/vue'
import type { AdminCourseware, CoursewareBook, CoursewareOutline, LessonLanguage, LessonMode, SaveCoursewareOutlineRequest } from '@oj2/contract'
import { COURSEWARE_MAX_BYTES, COURSEWARE_MAX_PROBLEMS } from '@oj2/contract'
import ProblemPicker from 'oj/task/components/ProblemPicker.vue'
import { errorMessage } from 'utils/api'
import PageHeader from '../components/PageHeader.vue'
import { getAdminCoursewareOutline, getAdminCoursewares, saveCoursewareOutline, uploadCourseware } from '../api'
import { parseOutline } from './outline'

/**
 * 一本教材的目录（设计第 6 节）：章 → 节，节里挂课件。粘贴书的目录文本一次生成章节，之后改名、调顺序、增删；
 * 节里从课件库挑课件，或者直接上传一个新的（传进库并挂到这一节，顺手把整本目录存一次）；
 * 节里还可以挂讲完要练的题（选题弹框挑），上课时一键发成课堂任务（设计第 11 节）。
 * 整本目录只有一个「保存」，和「数据分析」的出题页一样。
 */
const props = defineProps<{ bookID: string }>()
const bookId = computed(() => Number(props.bookID))

const message = useMessage()

interface ItemState {
  id: number
  title: string
}
/** 节里挂的题：id 是展示题号（选题弹框交回来的就是它） */
interface ProblemState {
  id: string
  title?: string
}
interface SectionState {
  key: number
  id?: number
  title: string
  items: ItemState[]
  problems: ProblemState[]
}
interface ChapterState {
  key: number
  id?: number
  title: string
  sections: SectionState[]
}

let nextKey = 1
const book = ref<CoursewareBook | null>(null)
const chapters = ref<ChapterState[]>([])
const library = ref<AdminCourseware[]>([])
const loading = ref(true)
const saving = ref(false)
const saved = ref('')

const showPaste = ref(false)
const pasteText = ref('')
const pastePreview = computed(() => parseOutline(pasteText.value))

const fileInput = ref<HTMLInputElement | null>(null)
const uploadSection = ref<SectionState | null>(null)
const uploading = ref(false)

function fromOutline(outline: CoursewareOutline) {
  book.value = outline.book
  chapters.value = outline.chapters.map((ch) => ({
    key: nextKey++,
    id: ch.id,
    title: ch.title,
    sections: ch.sections.map((s) => ({
      key: nextKey++,
      id: s.id,
      title: s.title,
      items: s.items.map((i) => ({ id: i.id, title: i.title })),
      problems: s.problems.map((p) => ({ id: p.displayId, title: p.title })),
    })),
  }))
  saved.value = JSON.stringify(toRequest())
}

function toRequest(): SaveCoursewareOutlineRequest {
  return {
    chapters: chapters.value.map((ch) => ({
      id: ch.id,
      title: ch.title.trim(),
      sections: ch.sections.map((s) => ({ id: s.id, title: s.title.trim(), items: s.items.map((i) => i.id), problems: s.problems.map((p) => p.id) })),
    })),
  }
}

const dirty = computed(() => !loading.value && JSON.stringify(toRequest()) !== saved.value)
const blankTitle = computed(() => chapters.value.some((ch) => !ch.title.trim() || ch.sections.some((s) => !s.title.trim())))

async function load() {
  loading.value = true
  try {
    const [outline, coursewares] = await Promise.all([getAdminCoursewareOutline(bookId.value), getAdminCoursewares()])
    library.value = coursewares
    fromOutline(outline)
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    loading.value = false
  }
}

async function save({ quiet = false } = {}) {
  if (blankTitle.value) {
    message.warning('有章或节的标题是空的')
    return false
  }
  saving.value = true
  try {
    fromOutline(await saveCoursewareOutline(bookId.value, toRequest()))
    if (!quiet) message.success('目录存好了')
    return true
  } catch (err) {
    message.error(errorMessage(err))
    return false
  } finally {
    saving.value = false
  }
}

// ---------------------------------------------------------------- 编辑

function move<T>(list: T[], index: number, delta: number) {
  const target = index + delta
  if (target < 0 || target >= list.length) return
  const [moved] = list.splice(index, 1)
  list.splice(target, 0, moved!)
}

function addChapter() {
  chapters.value.push({ key: nextKey++, title: '', sections: [{ key: nextKey++, title: '', items: [], problems: [] }] })
}

function addSection(chapter: ChapterState) {
  chapter.sections.push({ key: nextKey++, title: '', items: [], problems: [] })
}

function removeChapter(index: number) {
  const chapter = chapters.value[index]!
  const count = chapter.sections.reduce((n, s) => n + s.items.length, 0)
  if (count && !window.confirm(`「${chapter.title}」下面挂着 ${count} 个课件，确定删掉这一章？`)) return
  chapters.value.splice(index, 1)
}

function removeSection(chapter: ChapterState, index: number) {
  const section = chapter.sections[index]!
  if (section.items.length && !window.confirm(`「${section.title}」里挂着 ${section.items.length} 个课件，确定删掉这一节？`)) return
  chapter.sections.splice(index, 1)
}

function attachOptions(section: SectionState) {
  const taken = new Set(section.items.map((i) => i.id))
  return library.value.filter((c) => !taken.has(c.id)).map((c) => ({ label: c.title, value: c.id }))
}

function attach(section: SectionState, id: number | null) {
  const found = library.value.find((c) => c.id === id)
  if (found && !section.items.some((i) => i.id === found.id)) section.items.push({ id: found.id, title: found.title })
}

function applyPaste() {
  for (const parsed of pastePreview.value) {
    chapters.value.push({
      key: nextKey++,
      title: parsed.title,
      sections: parsed.sections.map((title) => ({ key: nextKey++, title, items: [], problems: [] })),
    })
  }
  pasteText.value = ''
  showPaste.value = false
}

// ---- 节里挂题：选题弹框和课堂任务那个是同一个，语言默认跟教材，只用来筛题（发的时候再选） ----
const picking = ref(false)
const pickSection = ref<SectionState | null>(null)
const pickLanguage = ref<LessonLanguage>('Python')
const pickMode = ref<LessonMode>('code')
function openPicker(section: SectionState) {
  pickSection.value = section
  pickLanguage.value = book.value?.language === 'c' ? 'C' : 'Python'
  pickMode.value = 'code'
  picking.value = true
}
function picked(_ids: string[], list: ProblemState[]) {
  const section = pickSection.value
  picking.value = false
  if (!section) return
  if (list.length > COURSEWARE_MAX_PROBLEMS) {
    message.warning(`一节最多挂 ${COURSEWARE_MAX_PROBLEMS} 道题（课堂任务一次最多布置这么多）`)
    return
  }
  section.problems = list
}

/** 直接往这一节传一个新课件：传进库、挂上，再把整本目录存一次（一步完成，设计第 6 节） */
function pickUpload(section: SectionState) {
  uploadSection.value = section
  fileInput.value?.click()
}

async function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const section = uploadSection.value
  if (!file || !section) return
  if (file.size > COURSEWARE_MAX_BYTES) {
    message.error(`一个课件最大 ${COURSEWARE_MAX_BYTES / 1024 / 1024}MB`)
    return
  }
  uploading.value = true
  try {
    const created = await uploadCourseware(file)
    library.value = [created, ...library.value]
    section.items.push({ id: created.id, title: created.title })
    if (await save({ quiet: true })) {
      const problems = created.compat.issues.length + created.refs.external.length + created.refs.relative.length
      if (problems) message.warning(`「${created.title}」传好了，检查出 ${problems} 处问题`, { duration: 6000 })
      else message.success(`「${created.title}」传好了，目录也存了`)
    }
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    uploading.value = false
  }
}

onBeforeRouteLeave(() => !dirty.value || window.confirm('目录还没保存，确定离开？'))
useEventListener(window, 'beforeunload', (event: BeforeUnloadEvent) => {
  if (dirty.value) event.preventDefault()
})

watch(bookId, load, { immediate: true })
</script>

<template>
  <PageHeader :title="book ? `${book.name} · 目录` : '目录'" :back="{ name: 'admin courseware books' }">
    <template #extra>
      <n-tag v-if="book?.archived" size="small" :bordered="false">已归档</n-tag>
      <n-tag v-if="dirty" size="small" :bordered="false" type="warning">没保存</n-tag>
    </template>
    <template #actions>
      <n-button @click="showPaste = true">粘贴目录</n-button>
      <n-button type="primary" :disabled="!dirty" :loading="saving" @click="save()">保存</n-button>
    </template>
  </PageHeader>

  <n-spin v-if="loading" size="small" />
  <template v-else>
    <n-empty v-if="!chapters.length" description="还没有章节">
      <template #extra>
        <n-button type="primary" @click="showPaste = true">粘贴目录</n-button>
      </template>
    </n-empty>

    <div class="chapters">
      <n-card v-for="(chapter, ci) in chapters" :key="chapter.key" size="small" class="chapter">
        <div class="row chapterRow">
          <n-input v-model:value="chapter.title" placeholder="章的标题" maxlength="200" class="title" />
          <n-button-group size="small">
            <n-button :disabled="ci === 0" title="上移" @click="move(chapters, ci, -1)"><Icon icon="ph:arrow-up" /></n-button>
            <n-button :disabled="ci === chapters.length - 1" title="下移" @click="move(chapters, ci, 1)"><Icon icon="ph:arrow-down" /></n-button>
          </n-button-group>
          <n-button size="small" type="error" ghost @click="removeChapter(ci)">删这一章</n-button>
        </div>

        <div v-for="(section, si) in chapter.sections" :key="section.key" class="section">
          <div class="row">
            <n-input v-model:value="section.title" size="small" placeholder="节的标题" maxlength="200" class="title" />
            <n-button-group size="small">
              <n-button :disabled="si === 0" title="上移" @click="move(chapter.sections, si, -1)"><Icon icon="ph:arrow-up" /></n-button>
              <n-button :disabled="si === chapter.sections.length - 1" title="下移" @click="move(chapter.sections, si, 1)"
                ><Icon icon="ph:arrow-down"
              /></n-button>
            </n-button-group>
            <n-button size="small" quaternary type="error" @click="removeSection(chapter, si)">删</n-button>
          </div>
          <div class="items">
            <span v-for="(item, ii) in section.items" :key="item.id" class="item">
              <n-button text size="tiny" :disabled="ii === 0" title="往前挪" @click="move(section.items, ii, -1)"><Icon icon="ph:caret-left" /></n-button>
              {{ item.title }}
              <n-button text size="tiny" :disabled="ii === section.items.length - 1" title="往后挪" @click="move(section.items, ii, 1)"
                ><Icon icon="ph:caret-right"
              /></n-button>
              <n-button text size="tiny" type="error" title="从这一节摘掉" @click="section.items.splice(ii, 1)"><Icon icon="ph:x" /></n-button>
            </span>
            <n-select
              size="small"
              filterable
              :value="null"
              :options="attachOptions(section)"
              placeholder="从课件库挑一个"
              class="attach"
              @update:value="(v: number | null) => attach(section, v)"
            />
            <n-button size="small" :loading="uploading && uploadSection === section" :disabled="uploading" @click="pickUpload(section)">上传新的</n-button>
          </div>
          <div class="items">
            <span v-for="(problem, pi) in section.problems" :key="problem.id" class="item problem">
              <b>{{ problem.id }}</b>
              {{ problem.title }}
              <n-button text size="tiny" type="error" title="从这一节摘掉" @click="section.problems.splice(pi, 1)"><Icon icon="ph:x" /></n-button>
            </span>
            <n-button size="small" @click="openPicker(section)">
              <template #icon><Icon icon="ph:list-checks" /></template>
              {{ section.problems.length ? '改题目' : '挂题目' }}
            </n-button>
          </div>
        </div>
        <n-button size="small" dashed class="addSection" @click="addSection(chapter)">加一节</n-button>
      </n-card>
    </div>
    <n-button v-if="chapters.length" dashed class="addChapter" @click="addChapter">加一章</n-button>
  </template>

  <ProblemPicker
    v-model:show="picking"
    v-model:language="pickLanguage"
    v-model:lesson-mode="pickMode"
    :initial="pickSection?.problems ?? []"
    :saving="false"
    mode="pick"
    @confirm="picked"
  />

  <input ref="fileInput" type="file" accept=".html,.htm,text/html" hidden @change="onPick" />

  <n-modal v-model:show="showPaste" preset="card" title="粘贴目录" style="width: 720px" :bordered="false">
    <div class="paste">
      <n-input
        v-model:value="pasteText"
        type="textarea"
        :rows="14"
        placeholder="第一章 初识 Python&#10;  1.1 Python 简介&#10;  1.2 第一个程序&#10;第二章 变量与数据类型&#10;  2.1 变量"
      />
      <div class="pastePreview">
        <n-text depth="3">会生成 {{ pastePreview.length }} 章、{{ pastePreview.reduce((n, c) => n + c.sections.length, 0) }} 节：</n-text>
        <div v-for="(c, i) in pastePreview" :key="i" class="previewChapter">
          <b>{{ c.title }}</b>
          <div v-for="(s, j) in c.sections" :key="j" class="previewSection">{{ s }}</div>
        </div>
      </div>
    </div>
    <template #footer>
      <div style="display: flex; justify-content: flex-end; gap: 8px">
        <n-button @click="showPaste = false">算了</n-button>
        <n-button type="primary" :disabled="!pastePreview.length" @click="applyPaste">加到目录里</n-button>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.chapters {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.chapterRow .title {
  font-weight: 600;
}
.title {
  flex: 1;
  min-width: 0;
}
.section {
  margin: 10px 0 0 24px;
  padding-left: 12px;
  border-left: 2px solid rgba(128, 128, 128, 0.2);
}
.items {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}
.item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(24, 160, 88, 0.1);
  font-size: 13px;
}
.item.problem {
  background: rgba(32, 128, 240, 0.1);
}
.attach {
  width: 220px;
}
.addSection {
  margin: 10px 0 0 24px;
}
.addChapter {
  margin-top: 12px;
}
.paste {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.pastePreview {
  max-height: 320px;
  overflow: auto;
  font-size: 13px;
}
.previewChapter {
  margin-top: 6px;
}
.previewSection {
  padding-left: 16px;
  opacity: 0.8;
}
</style>
