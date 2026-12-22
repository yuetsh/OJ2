<script setup lang="ts">
import type { AdminCourseware } from '@oj2/contract'
import UserName from 'shared/components/UserName.vue'
import { errorMessage } from 'utils/api'
import { parseTime } from 'utils/functions'
import { updateCourseware } from '../../api'
import { fileSize } from '../files'
import CoursewareChecks from './CoursewareChecks.vue'

/** 一个课件的弹框：改名、看检查结果。上传或换文件之后查出问题时也当场打开它 */
const props = defineProps<{ courseware: AdminCourseware | null; heading: string }>()
const emit = defineEmits<{ close: []; saved: [courseware: AdminCourseware] }>()
const message = useMessage()

const title = ref('')
const saving = ref(false)
const changed = computed(() => !!title.value.trim() && title.value.trim() !== props.courseware?.title)

watch(
  () => props.courseware,
  (c) => (title.value = c?.title ?? ''),
  { immediate: true },
)

async function save() {
  if (!props.courseware || !changed.value) return
  saving.value = true
  try {
    emit('saved', await updateCourseware(props.courseware.id, { title: title.value.trim(), description: props.courseware.description }))
    emit('close')
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <n-modal :show="!!courseware" preset="card" :title="heading" style="width: 640px" :bordered="false" @update:show="(v: boolean) => !v && emit('close')">
    <template v-if="courseware">
      <n-form label-placement="left" label-width="auto">
        <n-form-item label="标题">
          <n-input v-model:value="title" maxlength="128" @keyup.enter="save" />
        </n-form-item>
      </n-form>
      <CoursewareChecks :courseware="courseware" />
      <n-text depth="3" class="meta">
        {{ fileSize(courseware.size) }} · <UserName :username="courseware.uploadedBy.username" /> · {{ parseTime(courseware.updatedAt, 'M月D日 HH:mm') }} 更新
      </n-text>
    </template>
    <template #footer>
      <div class="footer">
        <n-button @click="emit('close')">关闭</n-button>
        <n-button type="primary" :disabled="!changed" :loading="saving" @click="save">改名</n-button>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.meta {
  display: block;
  margin-top: 12px;
  font-size: 13px;
}
.footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
