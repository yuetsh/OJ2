<script setup lang="ts">
import { Icon } from '@iconify/vue'
import type { CoursewareBook, CoursewareLanguage, SaveCoursewareBookRequest } from '@oj2/contract'
import { NButton, NTag } from 'naive-ui'
import { errorMessage } from 'utils/api'
import PageHeader from '../components/PageHeader.vue'
import { createCoursewareBook, deleteCoursewareBook, getAdminCoursewareBooks, reorderCoursewareBooks, updateCoursewareBook } from '../api'
import CoursewareNav from './components/CoursewareNav.vue'

/**
 * 后台教材列表（设计第 3、6 节）：教材是一张可以新建的列表，改版时新建一本、粘贴新目录、再从库里把课件挑进去；
 * 旧版不用了就归档（前台不再显示，章节和引用都不动）。拖动排先后，前台的标签照这个顺序。
 */
const router = useRouter()
const message = useMessage()
const dialog = useDialog()

const LANGUAGES: { label: string; value: CoursewareLanguage }[] = [
  { label: 'Python', value: 'python' },
  { label: 'C 语言', value: 'c' },
]

const books = ref<CoursewareBook[]>([])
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
    books.value = await getAdminCoursewareBooks()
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

function remove(book: CoursewareBook) {
  dialog.warning({
    title: `删掉「${book.name}」？`,
    content: '章节和挂在节里的引用会一起删掉，课件本身还在课件库里。不再用的旧版建议「归档」而不是删。',
    positiveText: '删掉',
    negativeText: '算了',
    onPositiveClick: async () => {
      try {
        await deleteCoursewareBook(book.id)
        books.value = books.value.filter((b) => b.id !== book.id)
      } catch (err) {
        message.error(errorMessage(err))
      }
    },
  })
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
          () => '编辑目录',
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
  <PageHeader title="课件" description="教材 → 章 → 节，节里挂课件。改版时新建一本教材、粘贴新目录，再把库里已有的课件挑进去；旧版不用了就归档。">
    <template #extra>
      <CoursewareNav />
    </template>
    <template #actions>
      <n-button type="primary" @click="openForm(null)">新建教材</n-button>
    </template>
  </PageHeader>

  <n-data-table :columns="columns" :data="books" :loading="loading" :row-key="(row: CoursewareBook) => row.id" :row-props="rowProps" />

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
:deep(.handle) {
  display: flex;
  opacity: 0.4;
  cursor: grab;
}
:deep(tr.dragging) {
  opacity: 0.35;
}
</style>
