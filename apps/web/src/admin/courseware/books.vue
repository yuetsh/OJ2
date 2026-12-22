<script setup lang="ts">
import { Icon } from '@iconify/vue'
import type { AdminCourseware, CoursewareBook, CoursewareLanguage, SaveCoursewareBookRequest } from '@oj2/contract'
import { NButton, NTag } from 'naive-ui'
import { errorMessage } from 'utils/api'
import PageHeader from '../components/PageHeader.vue'
import {
  createCoursewareBook,
  deleteCourseware,
  deleteCoursewareBook,
  getAdminCoursewareBooks,
  getAdminCoursewareOutline,
  getAdminCoursewares,
  getCoursewareOrphanFiles,
  removeCoursewareOrphanFiles,
  reorderCoursewareBooks,
  updateCoursewareBook,
} from '../api'
import { fileSize } from './files'

/**
 * 后台「课件」的首页，教材列表（设计第 3、6 节）。课件在各本教材的目录里管（book.vue），没有单独的课件库（设计第 14 节）。
 * 旧版教材不用了就归档（前台不再显示，章节和课件都不动）。拖动排先后，前台照这个顺序。
 * 「清理旧文件」删掉换文件、删课件之后留在磁盘上没人用的文件（设计第 13 节）。
 */
const router = useRouter()
const message = useMessage()
const dialog = useDialog()

const LANGUAGES: { label: string; value: CoursewareLanguage }[] = [
  { label: 'Python', value: 'python' },
  { label: 'C 语言', value: 'c' },
]

const books = ref<CoursewareBook[]>([])
/** 没挂在任何一节的课件。平时没有，删章节、删教材时课件没删成才会留下，列出来免得没人管 */
const loose = ref<AdminCourseware[]>([])
const loading = ref(true)
const dragId = ref<number | null>(null)

/** 新建和改名共用一个弹框：editing 为 null 是新建 */
const showForm = ref(false)
const editing = ref<CoursewareBook | null>(null)
const form = reactive<SaveCoursewareBookRequest>({ name: '', language: 'python', archived: false })
const saving = ref(false)

async function load() {
  loading.value = true
  try {
    const [list, coursewares] = await Promise.all([getAdminCoursewareBooks(), getAdminCoursewares()])
    books.value = list
    loose.value = coursewares.filter((c) => !c.usedBy.length)
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    loading.value = false
  }
}

function openForm(book: CoursewareBook | null) {
  editing.value = book
  Object.assign(form, book ? { name: book.name, language: book.language, archived: book.archived } : { name: '', language: 'python', archived: false })
  showForm.value = true
}

async function save() {
  saving.value = true
  try {
    const body = { ...form, name: form.name.trim() }
    if (editing.value) {
      await updateCoursewareBook(editing.value.id, body)
      showForm.value = false
      await load()
    } else {
      const created = await createCoursewareBook(body)
      showForm.value = false
      router.push({ name: 'admin courseware book', params: { bookID: created.id } })
    }
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    saving.value = false
  }
}

async function toggleArchived(book: CoursewareBook) {
  try {
    await updateCoursewareBook(book.id, { name: book.name, language: book.language, archived: !book.archived })
    await load()
  } catch (err) {
    message.error(errorMessage(err))
  }
}

/** 删教材连里面的课件一起删。先看有几个，弹框里说清楚 */
async function remove(book: CoursewareBook) {
  let ids: number[]
  try {
    const outline = await getAdminCoursewareOutline(book.id)
    ids = outline.chapters.flatMap((ch) => ch.sections.flatMap((s) => s.items.map((i) => i.id)))
  } catch (err) {
    message.error(errorMessage(err))
    return
  }
  dialog.warning({
    title: `删掉「${book.name}」？`,
    content: ids.length ? `章节和里面的 ${ids.length} 个课件会一起删掉，找不回来。只是不想在前台显示的话，用「归档」。` : '章节会一起删掉。',
    positiveText: '删掉',
    negativeText: '算了',
    onPositiveClick: async () => {
      try {
        await deleteCoursewareBook(book.id)
        // 别的教材里还挂着的不删
        const unused = (await getAdminCoursewares()).filter((c) => ids.includes(c.id) && !c.usedBy.length)
        await Promise.all(unused.map((c) => deleteCourseware(c.id)))
      } catch (err) {
        message.error(errorMessage(err))
      }
      await load()
    },
  })
}

function removeLoose(courseware: AdminCourseware) {
  dialog.warning({
    title: `删掉「${courseware.title}」？`,
    content: '马上就删，找不回来。',
    positiveText: '删掉',
    negativeText: '算了',
    onPositiveClick: async () => {
      try {
        await deleteCourseware(courseware.id)
        loose.value = loose.value.filter((c) => c.id !== courseware.id)
      } catch (err) {
        message.error(errorMessage(err))
      }
    },
  })
}

const cleaning = ref(false)
async function cleanOrphans() {
  cleaning.value = true
  try {
    const found = await getCoursewareOrphanFiles()
    if (!found.count) {
      message.info('没有要清理的旧文件')
      return
    }
    dialog.warning({
      title: '清理旧文件',
      content: `有 ${found.count} 个文件没有课件在用，共 ${fileSize(found.bytes)}，删掉之后找不回来。`,
      positiveText: '删掉',
      negativeText: '算了',
      onPositiveClick: async () => {
        try {
          const removed = await removeCoursewareOrphanFiles()
          message.success(`删掉了 ${removed.count} 个，腾出 ${fileSize(removed.bytes)}`)
        } catch (err) {
          message.error(errorMessage(err))
        }
      },
    })
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    cleaning.value = false
  }
}

async function drop(target: CoursewareBook) {
  const fromId = dragId.value
  dragId.value = null
  if (fromId === null || fromId === target.id) return
  const next = [...books.value]
  const fromIndex = next.findIndex((b) => b.id === fromId)
  const targetIndex = next.findIndex((b) => b.id === target.id)
  if (fromIndex < 0 || targetIndex < 0) return
  const [moved] = next.splice(fromIndex, 1)
  next.splice(targetIndex, 0, moved!)
  books.value = next
  try {
    await reorderCoursewareBooks(next.map((b) => b.id))
  } catch (err) {
    message.error(errorMessage(err))
    await load()
  }
}

function rowProps(row: CoursewareBook) {
  return {
    draggable: true,
    class: dragId.value === row.id ? 'dragging' : undefined,
    onDragstart: () => (dragId.value = row.id),
    onDragend: () => (dragId.value = null),
    onDragover: (e: DragEvent) => e.preventDefault(),
    onDrop: () => drop(row),
  }
}

const columns: DataTableColumn<CoursewareBook>[] = [
  {
    title: '',
    key: 'drag',
    width: 36,
    render: () => h('span', { class: 'handle', 'aria-hidden': 'true' }, h(Icon, { icon: 'ph:dots-six-vertical-bold', width: 16 })),
  },
  { title: '教材', key: 'name', minWidth: 200, render: (row) => h('span', { style: 'font-weight: 600' }, row.name) },
  { title: '语言', key: 'language', width: 90, render: (row) => (row.language === 'c' ? 'C 语言' : 'Python') },
  {
    title: '前台',
    key: 'archived',
    width: 90,
    render: (row) => h(NTag, { size: 'small', bordered: false, type: row.archived ? 'default' : 'success' }, () => (row.archived ? '已归档' : '显示')),
  },
  {
    title: '',
    key: 'actions',
    width: 320,
    render: (row) =>
      h('div', { style: 'display: flex; gap: 8px' }, [
        h(
          NButton,
          { size: 'small', type: 'primary', secondary: true, onClick: () => router.push({ name: 'admin courseware book', params: { bookID: row.id } }) },
          () => '目录和课件',
        ),
        h(NButton, { size: 'small', onClick: () => openForm(row) }, () => '改名'),
        h(NButton, { size: 'small', onClick: () => toggleArchived(row) }, () => (row.archived ? '取消归档' : '归档')),
        h(NButton, { size: 'small', type: 'error', ghost: true, onClick: () => remove(row) }, () => '删除'),
      ]),
  },
]

onMounted(load)
</script>

<template>
  <PageHeader title="课件">
    <template #actions>
      <n-button :loading="cleaning" @click="cleanOrphans">清理旧文件</n-button>
      <n-button type="primary" @click="openForm(null)">新建教材</n-button>
    </template>
  </PageHeader>

  <n-data-table :columns="columns" :data="books" :loading="loading" :row-key="(row: CoursewareBook) => row.id" :row-props="rowProps" />

  <section v-if="loose.length" class="loose">
    <h3>没挂在任何一节的课件</h3>
    <div v-for="c in loose" :key="c.id" class="looseRow">
      <span class="looseTitle">{{ c.title }}</span>
      <RouterLink v-slot="{ href }" :to="{ name: 'courseware play', params: { coursewareID: c.id }, query: { from: '/admin/courseware/books' } }" custom>
        <n-button size="small" tag="a" :href="href" target="_blank">预览</n-button>
      </RouterLink>
      <n-button size="small" type="error" ghost @click="removeLoose(c)">删除</n-button>
    </div>
  </section>

  <n-modal v-model:show="showForm" preset="card" :title="editing ? '改教材' : '新建教材'" style="width: 440px" :bordered="false">
    <n-form label-placement="left" label-width="auto">
      <n-form-item label="名称">
        <n-input v-model:value="form.name" maxlength="64" placeholder="比如：Python（2019 版）" @keyup.enter="form.name.trim() && save()" />
      </n-form-item>
      <n-form-item label="语言">
        <n-radio-group v-model:value="form.language">
          <n-radio v-for="l in LANGUAGES" :key="l.value" :value="l.value">{{ l.label }}</n-radio>
        </n-radio-group>
      </n-form-item>
    </n-form>
    <template #footer>
      <div style="display: flex; justify-content: flex-end; gap: 8px">
        <n-button @click="showForm = false">算了</n-button>
        <n-button type="primary" :disabled="!form.name.trim()" :loading="saving" @click="save">{{ editing ? '保存' : '建好，去填目录' }}</n-button>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.loose {
  margin-top: 24px;
}
.loose h3 {
  margin: 0 0 8px;
  font-size: 15px;
}
.looseRow {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
}
.looseTitle {
  flex: 1;
  min-width: 0;
}
:deep(.handle) {
  display: flex;
  opacity: 0.4;
  cursor: grab;
}
:deep(tr.dragging) {
  opacity: 0.35;
}
</style>
