<script setup lang="ts">
import { Icon } from '@iconify/vue'
import type { AdminCourseware, CoursewareBook, CoursewareOutline, LessonLanguage, LessonMode, SaveCoursewareOutlineRequest } from '@oj2/contract'
import { COURSEWARE_MAX_BYTES, COURSEWARE_MAX_ITEMS, COURSEWARE_MAX_PROBLEMS, COURSEWARE_MAX_TUTORIALS, COURSEWARE_TITLE_MAX, displayName } from '@oj2/contract'
import { getTutorials } from 'oj/api'
import VisibleSwitch from 'oj/courseware/components/VisibleSwitch.vue'
import { splitTitle } from 'oj/learn/utils'
import ProblemPicker from 'oj/task/components/ProblemPicker.vue'
import { useUserStore } from 'shared/store/user'
import { errorMessage } from 'utils/api'
import PageHeader from '../components/PageHeader.vue'
import {
  deleteCourseware,
  getAdminCoursewareOutline,
  getAdminCoursewares,
  reuploadCourseware,
  saveCoursewareOutline,
  updateCourseware,
  uploadCourseware,
} from '../api'
import CoursewareChecks from './components/CoursewareChecks.vue'
import CoursewareDetail from './components/CoursewareDetail.vue'
import CoursewareRequirements from './components/CoursewareRequirements.vue'
import { readHtmlTitle, sameTitle, TOO_LARGE } from './files'
import { parseOutline } from './outline'

/**
 * 一本教材的目录（设计第 6 节）：章 → 节 → 课件。粘贴书的目录文本一次生成章节，之后改名、调顺序、增删；
 * 节里还可以挂讲完要练的题（选题弹框挑），上课时一键发成课堂任务（设计第 11 节）。
 *
 * 课件就在它所在的那一节里管，没有单独的课件库（设计第 14 节）：一个课件只属于一节，一节可以有几个，也可以没有。
 * - 上传、换文件、改名、删除、「学生可看」：马上生效。上传要挂到节上，所以顺手把整本目录存一次。
 * - 章节的标题和顺序、课件挪到别的节、挂的题、对应的自学课（设计第 15 节）：改完点「保存」才生效，整本只有这一个「保存」。
 * - 删章、删节：里面的课件等目录存好了再一起删，保存之前都能反悔。
 */
const props = defineProps<{ bookID: string }>()
const bookId = computed(() => Number(props.bookID))

const message = useMessage()
const dialog = useDialog()
const userStore = useUserStore()

interface ItemState {
  id: number
  title: string
}
/** 节里挂的题：id 是展示题号（选题弹框交回来的就是它） */
interface ProblemState {
  id: string
  title?: string
}
interface TutorialState {
  id: number
  title: string
}
interface SectionState {
  key: number
  id?: number
  title: string
  items: ItemState[]
  problems: ProblemState[]
  /** 对应的自学课 */
  tutorials: TutorialState[]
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
/** 课件的检查结果、大小这些，目录里没有，按 id 查 */
const details = ref(new Map<number, AdminCourseware>())
/** 能挂的自学课，按那门课的顺序 */
const lessons = ref<TutorialState[]>([])
const lessonOptions = computed(() => lessons.value.map((t, i) => ({ label: `第 ${i + 1} 课 ${splitTitle(t.title).kp}`, value: t.id })))
const loading = ref(true)
const saving = ref(false)
const saved = ref('')

const showPaste = ref(false)
const pasteText = ref('')
const pastePreview = computed(() => parseOutline(pasteText.value))

const fileInput = ref<HTMLInputElement | null>(null)
/** 选的文件给谁：传到哪一节，或者换掉哪个课件 */
type FileTarget = { section: SectionState; item?: undefined } | { item: ItemState; section?: undefined }
const fileTarget = ref<FileTarget | null>(null)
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
      tutorials: s.tutorials.map((t) => ({ id: t.id, title: t.title })),
    })),
  }))
  saved.value = JSON.stringify(toRequest())
}

function toRequest(): SaveCoursewareOutlineRequest {
  return {
    chapters: chapters.value.map((ch) => ({
      id: ch.id,
      title: ch.title.trim(),
      sections: ch.sections.map((s) => ({
        id: s.id,
        title: s.title.trim(),
        items: s.items.map((i) => i.id),
        problems: s.problems.map((p) => p.id),
        tutorials: s.tutorials.map((t) => t.id),
      })),
    })),
  }
}

const dirty = computed(() => !loading.value && JSON.stringify(toRequest()) !== saved.value)
const blankTitle = computed(() => chapters.value.some((ch) => !ch.title.trim() || ch.sections.some((s) => !s.title.trim())))

async function load() {
  loading.value = true
  try {
    const [outline, coursewares] = await Promise.all([getAdminCoursewareOutline(bookId.value), getAdminCoursewares()])
    setDetails(coursewares)
    fromOutline(outline)
    // 自学课只列和教材同一门语言的。拉不到就挂不了，不影响管课件
    lessons.value = await getTutorials(outline.book.language).catch(() => [])
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    loading.value = false
  }
}

function setDetails(coursewares: AdminCourseware[]) {
  details.value = new Map(coursewares.map((c) => [c.id, c]))
}

const itemIds = (request: SaveCoursewareOutlineRequest) => request.chapters.flatMap((ch) => ch.sections.flatMap((s) => s.items))

/** 删掉的章节里的课件：目录已经存好了才删，别处还挂着的不删。没删成的会列在教材列表页上 */
async function deleteDropped(ids: number[]) {
  const coursewares = await getAdminCoursewares()
  const dropped = coursewares.filter((c) => ids.includes(c.id) && !c.usedBy.length)
  await Promise.all(dropped.map((c) => deleteCourseware(c.id)))
  setDetails(coursewares.filter((c) => !dropped.includes(c)))
}

async function save({ quiet = false } = {}) {
  if (blankTitle.value) {
    message.warning('有章或节的标题是空的')
    return false
  }
  saving.value = true
  try {
    const request = toRequest()
    const kept = itemIds(request)
    const dropped = itemIds(JSON.parse(saved.value) as SaveCoursewareOutlineRequest).filter((id) => !kept.includes(id))
    fromOutline(await saveCoursewareOutline(bookId.value, request))
    // 目录已经存上了，删课件失败不算保存失败
    if (dropped.length) await deleteDropped(dropped).catch((err) => message.error(`目录存好了，但课件没删掉：${errorMessage(err)}`))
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
  chapters.value.push({ key: nextKey++, title: '', sections: [{ key: nextKey++, title: '', items: [], problems: [], tutorials: [] }] })
}

function addSection(chapter: ChapterState) {
  chapter.sections.push({ key: nextKey++, title: '', items: [], problems: [], tutorials: [] })
}

/** 删章节前的那句话：几个课件会跟着没，其中几个是别的老师传的 */
function dropWarning(title: string, what: string, items: ItemState[]) {
  const others = items.filter((i) => othersName(i.id)).length
  return `「${title}」里有 ${items.length} 个课件${others ? `（${others} 个是别的老师传的）` : ''}，保存之后会一起删掉，找不回来。确定删掉这一${what}？`
}

function removeChapter(index: number) {
  const chapter = chapters.value[index]!
  const items = chapter.sections.flatMap((s) => s.items)
  if (items.length && !window.confirm(dropWarning(chapter.title, '章', items))) return
  chapters.value.splice(index, 1)
}

function removeSection(chapter: ChapterState, index: number) {
  const section = chapter.sections[index]!
  if (section.items.length && !window.confirm(dropWarning(section.title, '节', section.items))) return
  chapter.sections.splice(index, 1)
}

/** 「移到…」里列的节：按章分组，不列它现在在的这一节 */
function moveOptions(from: SectionState) {
  return chapters.value
    .map((ch) => ({
      type: 'group' as const,
      key: `chapter-${ch.key}`,
      label: ch.title || '（没写标题的章）',
      children: ch.sections.filter((s) => s !== from).map((s) => ({ label: s.title || '（没写标题的节）', value: s.key })),
    }))
    .filter((g) => g.children.length)
}

function moveItem(from: SectionState, item: ItemState, key: number) {
  const target = chapters.value.flatMap((ch) => ch.sections).find((s) => s.key === key)
  if (!target) return
  if (target.items.length >= COURSEWARE_MAX_ITEMS) {
    message.warning(`一节最多放 ${COURSEWARE_MAX_ITEMS} 个课件`)
    return
  }
  from.items = from.items.filter((i) => i.id !== item.id)
  target.items.push(item)
  message.info(`移到「${target.title}」了，点「保存」生效`)
}

function applyPaste() {
  for (const parsed of pastePreview.value) {
    chapters.value.push({
      key: nextKey++,
      title: parsed.title,
      sections: parsed.sections.map((title) => ({ key: nextKey++, title, items: [], problems: [], tutorials: [] })),
    })
  }
  pasteText.value = ''
  showPaste.value = false
}

function setTutorials(section: SectionState, ids: number[]) {
  if (ids.length > COURSEWARE_MAX_TUTORIALS) {
    message.warning(`一节最多对应 ${COURSEWARE_MAX_TUTORIALS} 课`)
    return
  }
  const known = new Map([...section.tutorials, ...lessons.value].map((t) => [t.id, t]))
  section.tutorials = ids.flatMap((id) => known.get(id) ?? [])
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

// ---------------------------------------------------------------- 课件：上传、换文件、改名、删除，马上生效

/** 弹框：改名，或者上传、换文件之后查出了问题 */
const detail = ref<AdminCourseware | null>(null)
const detailHeading = ref('')
function openDetail(id: number, heading = '课件') {
  detail.value = details.value.get(id) ?? null
  detailHeading.value = heading
}

function setVisible(id: number, studentVisible: boolean) {
  const found = details.value.get(id)
  if (found) details.value.set(id, { ...found, studentVisible })
}

/** 改过的课件：检查结果和目录里显示的名字一起更新 */
function updated(courseware: AdminCourseware) {
  details.value.set(courseware.id, courseware)
  for (const s of chapters.value.flatMap((ch) => ch.sections)) for (const i of s.items) if (i.id === courseware.id) i.title = courseware.title
}

/** 别的老师传的写名字，自己传的回空串。所有老师都能改（设计第 2 节第 7 条），不拦，但动别人的之前要说一声 */
function othersName(id: number) {
  const by = details.value.get(id)?.uploadedBy
  return !by || by.id === userStore.user?.id ? '' : by.realName || displayName(by.username)
}

const problemCount = (c: AdminCourseware) => c.compat.issues.length + c.refs.external.length + c.refs.relative.length

function pickFile(target: FileTarget) {
  // 上传完要把目录存一次，标题空着存不了：先说清楚，别等传完才发现
  if (target.section && blankTitle.value) {
    message.warning('有章或节的标题是空的，先填好再上传')
    return
  }
  const choose = () => {
    fileTarget.value = target
    fileInput.value?.click()
  }
  const owner = target.item && othersName(target.item.id)
  if (!owner) {
    choose()
    return
  }
  dialog.warning({
    title: `这是 ${owner} 传的`,
    content: '换了文件，所有老师打开的都是新的。想用自己的一份，可以在这一节另外上传一个。',
    positiveText: '还是要换',
    negativeText: '算了',
    onPositiveClick: choose,
  })
}

async function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const target = fileTarget.value
  if (!file || !target) return
  if (file.size > COURSEWARE_MAX_BYTES) {
    message.error(TOO_LARGE)
    return
  }
  uploading.value = true
  try {
    if (target.section) await upload(target.section, file)
    else await replace(target.item, file)
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    uploading.value = false
  }
}

async function upload(section: SectionState, file: File) {
  let created = await uploadCourseware(file)
  // 只差空格的就用节名：前台目录里课件名和节名一样时不再写一遍
  if (created.title !== section.title.trim() && sameTitle(created.title, section.title))
    created = await updateCourseware(created.id, { title: section.title.trim(), description: created.description })
  section.items.push({ id: created.id, title: created.title })
  if (!(await save({ quiet: true }))) {
    // 没挂上的课件哪儿也看不到，撤回来
    section.items = section.items.filter((i) => i.id !== created.id)
    await deleteCourseware(created.id)
    return
  }
  details.value.set(created.id, created)
  if (problemCount(created)) openDetail(created.id, '传好了，检查出一些问题')
  else message.success(`「${created.title}」传好了`)
}

async function replace(item: ItemState, file: File) {
  const [saved, title] = await Promise.all([reuploadCourseware(item.id, file), readHtmlTitle(file)])
  updated(saved)
  if (problemCount(saved)) openDetail(saved.id, '换好了，检查出一些问题')
  else message.success('换好了')
  if (!title || sameTitle(title, saved.title)) return
  dialog.info({
    title: '标题要不要也改？',
    content: `现在叫「${saved.title}」，新文件叫「${title}」。`,
    positiveText: '改成新的',
    negativeText: '不改',
    onPositiveClick: async () => {
      try {
        const renamed = await updateCourseware(saved.id, { title: title.slice(0, COURSEWARE_TITLE_MAX), description: saved.description })
        updated(renamed)
        if (detail.value?.id === renamed.id) detail.value = renamed
      } catch (err) {
        message.error(errorMessage(err))
      }
    },
  })
}

function removeItem(item: ItemState) {
  const owner = othersName(item.id)
  dialog.warning({
    title: `删掉「${item.title}」？`,
    content: `${owner ? `这是 ${owner} 传的。` : ''}马上就删，找不回来。`,
    positiveText: '删掉',
    negativeText: '算了',
    onPositiveClick: async () => {
      try {
        await deleteCourseware(item.id)
        for (const s of chapters.value.flatMap((ch) => ch.sections)) s.items = s.items.filter((i) => i.id !== item.id)
        // 服务器上的目录里也没有它了，「没保存」只看别的改动
        const request = JSON.parse(saved.value) as SaveCoursewareOutlineRequest
        for (const s of request.chapters.flatMap((ch) => ch.sections)) s.items = s.items.filter((id) => id !== item.id)
        saved.value = JSON.stringify(request)
        details.value.delete(item.id)
      } catch (err) {
        message.error(errorMessage(err))
      }
    },
  })
}

/** 预览开在新标签：目录可能还有没保存的改动 */
function previewTo(item: ItemState) {
  return { name: 'courseware play', params: { coursewareID: item.id }, query: { from: `/admin/courseware/book/${bookId.value}` } }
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

    <CoursewareRequirements v-if="chapters.length" class="requirements" />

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
          <div v-for="(item, ii) in section.items" :key="item.id" class="courseware">
            <Icon icon="ph:file-html" width="18" class="fileIcon" />
            <span class="coursewareTitle" :title="item.title">{{ item.title }}</span>
            <button v-if="details.get(item.id)" class="checks" title="看检查结果" @click="openDetail(item.id)">
              <CoursewareChecks :courseware="details.get(item.id)!" compact />
            </button>
            <span v-if="othersName(item.id)" class="owner">{{ othersName(item.id) }}</span>
            <span class="grow" />
            <VisibleSwitch
              v-if="details.get(item.id)"
              :id="item.id"
              :title="item.title"
              :visible="details.get(item.id)!.studentVisible"
              @change="(v) => setVisible(item.id, v)"
            />
            <n-button-group v-if="section.items.length > 1" size="tiny">
              <n-button :disabled="ii === 0" title="上移" @click="move(section.items, ii, -1)"><Icon icon="ph:arrow-up" /></n-button>
              <n-button :disabled="ii === section.items.length - 1" title="下移" @click="move(section.items, ii, 1)"><Icon icon="ph:arrow-down" /></n-button>
            </n-button-group>
            <RouterLink v-slot="{ href }" :to="previewTo(item)" custom>
              <n-button size="tiny" tag="a" :href="href" target="_blank">预览</n-button>
            </RouterLink>
            <n-button size="tiny" :loading="uploading && fileTarget?.item?.id === item.id" :disabled="uploading" @click="pickFile({ item })">换文件</n-button>
            <n-button size="tiny" @click="openDetail(item.id)">改名</n-button>
            <n-popselect
              :value="null"
              :options="moveOptions(section)"
              trigger="click"
              scrollable
              @update:value="(key: number | null) => key !== null && moveItem(section, item, key)"
            >
              <n-button size="tiny">移到…</n-button>
            </n-popselect>
            <n-button size="tiny" type="error" ghost @click="removeItem(item)">删除</n-button>
          </div>
          <div v-if="section.problems.length" class="items">
            <span v-for="(problem, pi) in section.problems" :key="problem.id" class="item problem">
              <b>{{ problem.id }}</b>
              {{ problem.title }}
              <n-button text size="tiny" type="error" title="从这一节摘掉" @click="section.problems.splice(pi, 1)"><Icon icon="ph:x" /></n-button>
            </span>
          </div>
          <div v-if="section.tutorials.length" class="items">
            <span v-for="(t, ti) in section.tutorials" :key="t.id" class="item tutorial" :title="t.title">
              自学：{{ splitTitle(t.title).kp }}
              <n-button text size="tiny" type="error" title="从这一节摘掉" @click="section.tutorials.splice(ti, 1)"><Icon icon="ph:x" /></n-button>
            </span>
          </div>
          <div class="items">
            <n-button
              size="small"
              :loading="uploading && fileTarget?.section === section"
              :disabled="uploading || section.items.length >= COURSEWARE_MAX_ITEMS"
              @click="pickFile({ section })"
            >
              <template #icon><Icon icon="ph:upload-simple" /></template>
              上传课件
            </n-button>
            <n-button size="small" @click="openPicker(section)">
              <template #icon><Icon icon="ph:list-checks" /></template>
              {{ section.problems.length ? '改题目' : '挂题目' }}
            </n-button>
            <n-popselect
              v-if="lessonOptions.length"
              multiple
              scrollable
              trigger="click"
              :value="section.tutorials.map((t) => t.id)"
              :options="lessonOptions"
              @update:value="(ids: number[]) => setTutorials(section, ids)"
            >
              <n-button size="small">
                <template #icon><Icon icon="ph:student" /></template>
                {{ section.tutorials.length ? '改自学课' : '挂自学课' }}
              </n-button>
            </n-popselect>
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

  <CoursewareDetail :courseware="detail" :heading="detailHeading" @close="detail = null" @saved="updated" />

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
.item.tutorial {
  background: rgba(240, 160, 32, 0.12);
}
.courseware {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  background: rgba(24, 160, 88, 0.08);
}
.fileIcon {
  flex: none;
  opacity: 0.6;
}
.coursewareTitle {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.checks {
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.owner {
  font-size: 13px;
  opacity: 0.6;
}
.grow {
  flex: 1;
}
.requirements {
  margin-bottom: 12px;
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
