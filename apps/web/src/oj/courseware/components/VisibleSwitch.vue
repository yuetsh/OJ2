<script setup lang="ts">
import { setCoursewareVisibility } from 'oj/api'
import { errorMessage } from 'utils/api'

/** 「学生可看」的开关（设计第 15 节），前台课件页和后台目录共用。拨了马上生效 */
const props = defineProps<{ id: number; title: string; visible: boolean }>()
const emit = defineEmits<{ change: [visible: boolean] }>()
const message = useMessage()
const saving = ref(false)

async function toggle(visible: boolean) {
  saving.value = true
  try {
    const saved = await setCoursewareVisibility(props.id, visible)
    emit('change', saved.studentVisible)
    message.success(saved.studentVisible ? `学生能在「自学」里看到「${props.title}」了` : `「${props.title}」学生看不到了`)
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <label class="visible" :class="{ on: visible }">
    <n-switch size="small" :value="visible" :loading="saving" :aria-label="`学生可看：${title}`" @update:value="toggle" />
    学生可看
  </label>
</template>

<style scoped>
.visible {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  white-space: nowrap;
  opacity: 0.6;
  cursor: pointer;
}
.visible.on {
  opacity: 1;
}
</style>
