<script setup lang="ts">
import type { AdminCourseware } from '@oj2/contract'
import { COURSEWARE_MAX_BYTES } from '@oj2/contract'
import { NButton, NPopover } from 'naive-ui'
import UserName from 'shared/components/UserName.vue'
import { errorMessage } from 'utils/api'
import { parseTime } from 'utils/functions'
import PageHeader from '../components/PageHeader.vue'
import {
  deleteCourseware,
  getAdminCoursewares,
  getCoursewareOrphanFiles,
  removeCoursewareOrphanFiles,
  reuploadCourseware,
  updateCourseware,
  uploadCourseware,
} from '../api'
import CoursewareChecks from './components/CoursewareChecks.vue'
import CoursewareNav from './components/CoursewareNav.vue'
import CoursewareRequirements from './components/CoursewareRequirements.vue'

/**
 * 后台课件库（设计第 6 节）：所有课件一张表，显示标题、大小、检查结果、被哪几节引用、更新时间；
 * 可以上传、重新上传、改标题、删除、预览（预览走前台放映页，和课上放的是同一条路）。
 * 「清理旧文件」删掉重新上传、删课件之后留在磁盘上没人用的文件（设计第 13 节）。
 */
const router = useRouter()
const message = useMessage()
const dialog = useDialog()

const coursewares = ref<AdminCourseware[]>([])
const loading = ref(true)
const uploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
/** 重新上传哪一个；null = 上传新的 */
const reuploadTarget = ref<AdminCourseware | null>(null)

/** 详情弹框：上传完当场打开，也可以点「详情」打开 */
const detail = ref<AdminCourseware | null>(null)
const detailTitle = ref('')
const detailDescription = ref('')
const justUploaded = ref(false)
const saving = ref(false)

async function load() {
  loading.value = true
  try {
    coursewares.value = await getAdminCoursewares()
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    loading.value = false
  }
}

function pick(target: AdminCourseware | null) {
  reuploadTarget.value = target
  fileInput.value?.click()
}

async function onPick(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > COURSEWARE_MAX_BYTES) {
    message.error(`一个课件最大 ${COURSEWARE_MAX_BYTES / 1024 / 1024}MB`)
    return
  }
  uploading.value = true
  try {
    const target = reuploadTarget.value
    const saved = target ? await reuploadCourseware(target.id, file) : await uploadCourseware(file)
    await load()
    openDetail(saved, true)
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    uploading.value = false
  }
}

function openDetail(courseware: AdminCourseware, uploaded = false) {
  detail.value = courseware
  detailTitle.value = courseware.title
  detailDescription.value = courseware.description
  justUploaded.value = uploaded
}

async function saveDetail() {
  if (!detail.value) return
  saving.value = true
  try {
    await updateCourseware(detail.value.id, { title: detailTitle.value.trim(), description: detailDescription.value })
    detail.value = null
    await load()
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    saving.value = false
  }
}

function preview(courseware: AdminCourseware) {
  router.push({ name: 'courseware play', params: { coursewareID: courseware.id }, query: { from: '/admin/courseware/list' } })
}

function usageText(courseware: AdminCourseware) {
  return courseware.usedBy.map((u) => `${u.bookName} · ${u.chapterTitle} · ${u.sectionTitle}`)
}

function remove(courseware: AdminCourseware) {
  const used = usageText(courseware)
  dialog.warning({
    title: `删掉「${courseware.title}」？`,
    content: used.length ? `这些节里挂着它：\n${used.join('\n')}` : '',
    style: 'white-space: pre-line',
    positiveText: '删掉',
    negativeText: '算了',
    onPositiveClick: async () => {
      try {
        await deleteCourseware(courseware.id)
        coursewares.value = coursewares.value.filter((c) => c.id !== courseware.id)
      } catch (err) {
        message.error(errorMessage(err))
      }
    },
  })
}

function size(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const columns: DataTableColumn<AdminCourseware>[] = [
  {
    title: '标题',
    key: 'title',
    minWidth: 220,
    render: (row) =>
      h('div', [
        h('div', { style: 'font-weight: 600' }, row.title),
        row.description ? h('div', { style: 'font-size: 12px; opacity: 0.6' }, row.description) : null,
      ]),
  },
  {
    title: '检查',
    key: 'checks',
    minWidth: 180,
    render: (row) => h('div', { style: 'cursor: pointer', onClick: () => openDetail(row) }, h(CoursewareChecks, { courseware: row, compact: true })),
  },
  { title: '大小', key: 'size', width: 90, render: (row) => size(row.size) },
  {
    title: '用在',
    key: 'usedBy',
    width: 90,
    render: (row) =>
      row.usedBy.length
        ? h(
            NPopover,
            { trigger: 'hover' },
            {
              trigger: () => h('span', { style: 'cursor: help' }, `${row.usedBy.length} 节`),
              default: () =>
                h(
                  'div',
                  usageText(row).map((t) => h('div', t)),
                ),
            },
          )
        : h('span', { style: 'opacity: 0.5' }, '没用到'),
  },
  { title: '上传人', key: 'uploadedBy', width: 110, render: (row) => h(UserName, { username: row.uploadedBy.username }) },
  { title: '更新', key: 'updatedAt', width: 130, render: (row) => h('span', { style: 'white-space: nowrap' }, parseTime(row.updatedAt, 'M月D日 HH:mm')) },
  {
    title: '',
    key: 'actions',
    width: 290,
    render: (row) =>
      h('div', { style: 'display: flex; gap: 8px' }, [
        h(NButton, { size: 'small', type: 'primary', secondary: true, onClick: () => preview(row) }, () => '预览'),
        h(NButton, { size: 'small', onClick: () => openDetail(row) }, () => '详情'),
        h(NButton, { size: 'small', disabled: uploading.value, onClick: () => pick(row) }, () => '重新上传'),
        h(NButton, { size: 'small', type: 'error', ghost: true, onClick: () => remove(row) }, () => '删除'),
      ]),
  },
]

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
      content: `有 ${found.count} 个文件没有课件在用，共 ${size(found.bytes)}，删掉之后找不回来。`,
      positiveText: '删掉',
      negativeText: '算了',
      onPositiveClick: async () => {
        try {
          const removed = await removeCoursewareOrphanFiles()
          message.success(`删掉了 ${removed.count} 个，腾出 ${size(removed.bytes)}`)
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

onMounted(load)
</script>

<template>
  <PageHeader title="课件">
    <template #extra>
      <CoursewareNav />
    </template>
    <template #actions>
      <n-button :loading="cleaning" @click="cleanOrphans">清理旧文件</n-button>
      <n-button type="primary" :loading="uploading" @click="pick(null)">上传课件</n-button>
    </template>
  </PageHeader>

  <CoursewareRequirements class="requirements" />

  <n-data-table :columns="columns" :data="coursewares" :loading="loading" :row-key="(row: AdminCourseware) => row.id" />

  <input ref="fileInput" type="file" accept=".html,.htm,text/html" hidden @change="onPick" />

  <n-modal
    :show="!!detail"
    preset="card"
    :title="justUploaded ? '上传好了' : '课件详情'"
    style="width: 680px"
    :bordered="false"
    @update:show="(v: boolean) => !v && (detail = null)"
  >
    <template v-if="detail">
      <n-form label-placement="left" label-width="auto">
        <n-form-item label="标题">
          <n-input v-model:value="detailTitle" maxlength="128" />
        </n-form-item>
        <n-form-item label="说明">
          <n-input v-model:value="detailDescription" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" maxlength="2000" placeholder="可以不写" />
        </n-form-item>
      </n-form>
      <CoursewareChecks :courseware="detail" />
      <div v-if="detail.usedBy.length" class="usage">
        <n-text depth="3">用在：</n-text>
        <div v-for="u in usageText(detail)" :key="u">{{ u }}</div>
      </div>
    </template>
    <template #footer>
      <div class="footer">
        <n-button v-if="detail" @click="preview(detail)">预览</n-button>
        <span class="grow" />
        <n-button @click="detail = null">关闭</n-button>
        <n-button type="primary" :disabled="!detailTitle.trim()" :loading="saving" @click="saveDetail">保存</n-button>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.requirements {
  margin-bottom: 16px;
}
.usage {
  margin-top: 12px;
  font-size: 13px;
}
.footer {
  display: flex;
  gap: 8px;
}
.grow {
  flex: 1;
}
</style>
