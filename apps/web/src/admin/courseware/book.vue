<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useThemeVars } from 'naive-ui'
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
 * 左边选章、右边只列这一章的节，和前台目录一个样子；节里「课件」「题目」「自学课」各占一行。选中的章记在地址里，刷新还在。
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
const theme = useThemeVars()
const route = useRoute()
const router = useRouter()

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
/** 右边列的是第几章。按位置记：存一次目录，章的 key 就全换了 */
const chapterIndex = ref(Math.max(0, (Number(route.query.chapter) || 1) - 1))
const chapter = computed(() => chapters.value[chapterIndex.value] ?? null)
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
  clampChapter()
}

function clampChapter() {
  chapterIndex.value = Math.max(0, Math.min(chapterIndex.value, chapters.value.length - 1))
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
const isBlank = (ch: ChapterState) => !ch.title.trim() || ch.sections.some((s) => !s.title.trim())

/** 有标题空着就存不了。空的那一章不一定正开着，顺手切过去 */
function warnBlankTitle(text: string) {
  const index = chapters.value.findIndex(isBlank)
  if (index < 0) return false
  if (chapter.value && !isBlank(chapter.value)) chapterIndex.value = index
  message.warning(text)
  return true
}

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
  if (warnBlankTitle('有章或节的标题是空的')) return false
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
  chapterIndex.value = chapters.value.length - 1
}

function moveChapter(delta: number) {
  move(chapters.value, chapterIndex.value, delta)
  chapterIndex.value += delta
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
  clampChapter()
}

function removeSection(chapter: ChapterState, index: number) {
  const section = chapter.sections[index]!
  if (section.items.length && !window.confirm(dropWarning(section.title, '节', section.items))) return
  chapter.sections.splice(index, 1)
}

/** 课件那一行的「更多」。「移到」按章分组，不列它现在在的这一节 */
function moreOptions(section: SectionState, index: number): DropdownOption[] {
  const targets = chapters.value
    .map((ch) => ({
      key: `chapter-${ch.key}`,
      label: ch.title || '（没写标题的章）',
      children: ch.sections.filter((s) => s !== section).map((s) => ({ label: s.title || '（没写标题的节）', key: `to-${s.key}` })),
    }))
    .filter((g) => g.children.length)
  return [
    { label: '改名', key: 'rename' },
    ...(index > 0 ? [{ label: '上移', key: 'up' }] : []),
    ...(index < section.items.length - 1 ? [{ label: '下移', key: 'down' }] : []),
    ...(targets.length ? [{ label: '移到', key: 'move', children: targets }] : []),
    { type: 'divider', key: 'divider' },
    { label: '删除', key: 'remove', props: { style: { color: theme.value.errorColor } } },
  ]
}

function onMore(key: string | number, section: SectionState, item: ItemState, index: number) {
  if (key === 'rename') openDetail(item.id)
  else if (key === 'up') move(section.items, index, -1)
  else if (key === 'down') move(section.items, index, 1)
  else if (key === 'remove') removeItem(item)
  else if (String(key).startsWith('to-')) moveItem(section, item, Number(String(key).slice(3)))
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
  const first = chapters.value.length
  for (const parsed of pastePreview.value) {
    chapters.value.push({
      key: nextKey++,
      title: parsed.title,
      sections: parsed.sections.map((title) => ({ key: nextKey++, title, items: [], problems: [], tutorials: [] })),
    })
  }
  chapterIndex.value = first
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
/** 没查出问题的不标，标出来的才显眼 */
const flagged = (c: AdminCourseware | undefined) => !!c && (problemCount(c) > 0 || c.downlevel.failedBlocks > 0)

function pickFile(target: FileTarget) {
  // 上传完要把目录存一次，标题空着存不了：先说清楚，别等传完才发现
  if (target.section && warnBlankTitle('有章或节的标题是空的，先填好再上传')) return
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
  return { name: 'courseware play', params: { coursewareID: item.id }, query: { from: route.fullPath } }
}

onBeforeRouteLeave(() => !dirty.value || window.confirm('目录还没保存，确定离开？'))
useEventListener(window, 'beforeunload', (event: BeforeUnloadEvent) => {
  if (dirty.value) event.preventDefault()
})

watch(chapterIndex, (index) => void router.replace({ query: { ...route.query, chapter: index + 1 } }))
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

    <div v-if="chapters.length" class="body">
      <nav class="chapters" aria-label="章">
        <button
          v-for="(ch, ci) in chapters"
          :key="ch.key"
          class="chapterButton"
          :class="{ active: ci === chapterIndex }"
          :aria-current="ci === chapterIndex ? 'true' : undefined"
          @click="chapterIndex = ci"
        >
          {{ ch.title || '（没写标题）' }}
        </button>
        <n-button dashed class="addChapter" @click="addChapter">加一章</n-button>
      </nav>

      <main v-if="chapter" class="chapter">
        <div class="head chapterHead">
          <n-input v-model:value="chapter.title" size="large" placeholder="章的标题" maxlength="200" class="title chapterTitle">
            <template #suffix><Icon icon="ph:pencil-simple" class="pencil" /></template>
          </n-input>
          <n-button-group size="small">
            <n-button :disabled="chapterIndex === 0" title="这一章上移" @click="moveChapter(-1)"><Icon icon="ph:arrow-up" /></n-button>
            <n-button :disabled="chapterIndex === chapters.length - 1" title="这一章下移" @click="moveChapter(1)"><Icon icon="ph:arrow-down" /></n-button>
          </n-button-group>
          <n-button size="small" type="error" ghost @click="removeChapter(chapterIndex)">删这一章</n-button>
        </div>

        <section v-for="(section, si) in chapter.sections" :key="section.key" class="section">
          <div class="head">
            <n-input v-model:value="section.title" placeholder="节的标题" maxlength="200" class="title sectionTitle">
              <template #suffix><Icon icon="ph:pencil-simple" class="pencil" /></template>
            </n-input>
            <n-button-group size="small">
              <n-button :disabled="si === 0" title="这一节上移" @click="move(chapter.sections, si, -1)"><Icon icon="ph:arrow-up" /></n-button>
              <n-button :disabled="si === chapter.sections.length - 1" title="这一节下移" @click="move(chapter.sections, si, 1)"
                ><Icon icon="ph:arrow-down"
              /></n-button>
            </n-button-group>
            <n-button size="small" quaternary type="error" @click="removeSection(chapter, si)">删这一节</n-button>
          </div>

          <div class="line">
            <span class="label">课件</span>
            <div class="content">
              <div v-for="(item, ii) in section.items" :key="item.id" class="courseware">
                <span class="coursewareTitle" :title="item.title">{{ item.title }}</span>
                <button v-if="flagged(details.get(item.id))" class="checks" title="看检查结果" @click="openDetail(item.id)">
                  <CoursewareChecks :courseware="details.get(item.id)!" compact />
                </button>
                <span v-if="othersName(item.id)" class="owner">{{ othersName(item.id) }} 传的</span>
                <span class="actions">
                  <VisibleSwitch
                    v-if="details.get(item.id)"
                    :id="item.id"
                    :title="item.title"
                    :visible="details.get(item.id)!.studentVisible"
                    @change="(v) => setVisible(item.id, v)"
                  />
                  <RouterLink v-slot="{ href }" :to="previewTo(item)" custom>
                    <n-button size="small" tag="a" :href="href" target="_blank">预览</n-button>
                  </RouterLink>
                  <n-button size="small" :loading="uploading && fileTarget?.item?.id === item.id" :disabled="uploading" @click="pickFile({ item })"
                    >换文件</n-button
                  >
                  <n-dropdown trigger="click" :options="moreOptions(section, ii)" @select="(key: string | number) => onMore(key, section, item, ii)">
                    <n-button size="small" :aria-label="`更多：${item.title}`">更多</n-button>
                  </n-dropdown>
                </span>
              </div>
              <span v-if="!section.items.length" class="none">还没有</span>
            </div>
            <n-button
              size="small"
              class="add"
              :loading="uploading && fileTarget?.section === section"
              :disabled="uploading || section.items.length >= COURSEWARE_MAX_ITEMS"
              @click="pickFile({ section })"
            >
              <template #icon><Icon icon="ph:upload-simple" /></template>
              {{ section.items.length ? '再传一个' : '上传课件' }}
            </n-button>
          </div>

          <div class="line">
            <span class="label">题目</span>
            <div class="content">
              <ul v-if="section.problems.length" class="problems">
                <li v-for="(problem, pi) in section.problems" :key="problem.id" class="entry">
                  <span class="problemId">{{ problem.id }}</span>
                  <span class="entryTitle" :title="problem.title">{{ problem.title }}</span>
                  <button class="remove" title="从这一节摘掉" :aria-label="`摘掉 ${problem.id}`" @click="section.problems.splice(pi, 1)">
                    <Icon icon="ph:x" />
                  </button>
                </li>
              </ul>
              <span v-else class="none">还没有</span>
            </div>
            <n-button size="small" class="add" @click="openPicker(section)">
              <template #icon><Icon icon="ph:list-checks" /></template>
              {{ section.problems.length ? '改题目' : '挂题目' }}
            </n-button>
          </div>

          <div v-if="lessonOptions.length || section.tutorials.length" class="line">
            <span class="label">自学课</span>
            <div class="content">
              <ul v-if="section.tutorials.length" class="problems">
                <li v-for="(t, ti) in section.tutorials" :key="t.id" class="entry">
                  <span class="entryTitle" :title="t.title">{{ splitTitle(t.title).kp }}</span>
                  <button class="remove" title="从这一节摘掉" :aria-label="`摘掉 ${t.title}`" @click="section.tutorials.splice(ti, 1)">
                    <Icon icon="ph:x" />
                  </button>
                </li>
              </ul>
              <span v-else class="none">还没有</span>
            </div>
            <n-popselect
              v-if="lessonOptions.length"
              multiple
              scrollable
              trigger="click"
              :value="section.tutorials.map((t) => t.id)"
              :options="lessonOptions"
              @update:value="(ids: number[]) => setTutorials(section, ids)"
            >
              <n-button size="small" class="add">
                <template #icon><Icon icon="ph:student" /></template>
                {{ section.tutorials.length ? '改自学课' : '挂自学课' }}
              </n-button>
            </n-popselect>
          </div>
        </section>
        <n-button dashed @click="addSection(chapter)">加一节</n-button>
      </main>
    </div>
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
.requirements {
  margin-bottom: 16px;
}
.body {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

/* 左边：章 */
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
  font-size: 15px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
}
.chapterButton:hover {
  background: v-bind('theme.hoverColor');
}
.chapterButton:focus-visible,
.remove:focus-visible {
  outline: 2px solid v-bind('theme.primaryColor');
  outline-offset: -2px;
}
.chapterButton.active {
  background: v-bind('theme.actionColor');
  color: v-bind('theme.primaryColor');
  font-weight: 600;
}
.addChapter {
  margin-top: 8px;
}

/* 右边：这一章的节，一节一块 */
.chapter {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.head {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* 标题平时就是标题的样子，移上去、点进去才露出输入框的边 */
.title {
  flex: 1;
  min-width: 0;
  margin-left: -12px;
}
.title:not(:hover, .n-input--focus) {
  background-color: transparent;
}
.title:not(:hover, .n-input--focus) :deep(.n-input__border) {
  opacity: 0;
}
.title :deep(.n-input__input-el) {
  font-weight: 600;
}
.chapterTitle :deep(.n-input__input-el) {
  font-size: 20px;
}
.sectionTitle :deep(.n-input__input-el) {
  font-size: 17px;
}
.pencil {
  opacity: 0.5;
}
.section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 20px 16px;
  border: 1px solid v-bind('theme.borderColor');
  border-radius: 10px;
  background: v-bind('theme.cardColor');
}
.line {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) 112px;
  gap: 16px;
}
.line + .line {
  padding-top: 10px;
  border-top: 1px solid v-bind('theme.dividerColor');
}
.label,
.none {
  color: v-bind('theme.textColor3');
  line-height: 28px;
}
.content {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.courseware {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  width: 100%;
  min-height: 28px;
}
.coursewareTitle {
  min-width: 0;
  overflow: hidden;
  font-size: 15px;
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
  color: v-bind('theme.textColor3');
  font-size: 13px;
}
.actions {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

/* 定宽多列：题号一列列对齐 */
.problems {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 0 20px;
  width: 100%;
  margin: 0;
  padding: 0;
  list-style: none;
}
.entry {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 28px;
}
.problemId {
  flex: none;
  min-width: 2.8em;
  color: v-bind('theme.textColor3');
  font-variant-numeric: tabular-nums;
}
.entryTitle {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.remove {
  display: inline-flex;
  flex: none;
  padding: 4px;
  border: 0;
  border-radius: 4px;
  background: none;
  color: v-bind('theme.textColor3');
  cursor: pointer;
}
.remove:hover {
  background: v-bind('theme.hoverColor');
  color: v-bind('theme.errorColor');
}

/* 窄屏：章横过来，左右滑 */
@media (max-width: 900px) {
  .body {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .chapters {
    position: static;
    flex-direction: row;
    align-items: center;
    overflow-x: auto;
  }
  .chapterButton {
    flex: none;
    max-width: 220px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .addChapter {
    margin-top: 0;
  }
  .head {
    flex-wrap: wrap;
  }
  .title {
    flex-basis: 100%;
    margin-left: 0;
  }
  .section {
    padding: 12px;
  }
  .line {
    grid-template-columns: minmax(0, 1fr) 112px;
    gap: 4px 12px;
  }
  .content {
    grid-row: 2;
    grid-column: 1 / -1;
  }
  .actions {
    margin-left: 0;
  }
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
