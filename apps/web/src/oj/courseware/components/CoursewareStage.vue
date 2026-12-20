<script setup lang="ts">
import { fetchCoursewareFile } from 'oj/api'
import { STAGE_SANDBOX, stageBlob } from '../stage'

/**
 * 放课件的那块舞台：带 token 把文件取成 Blob，插好存储替身，交给 sandbox iframe（设计第 5 节）。
 * 前台放映页和后台预览都用它 —— 预览必须和放映走完全同一条路，老师在后台看到的就是课上放出来的样子。
 */
const props = defineProps<{ id: number; encoding: string }>()

const src = ref<string | null>(null)
const error = ref('')
const loading = ref(false)
let token = 0

async function load() {
  const mine = ++token
  release()
  error.value = ''
  loading.value = true
  try {
    const blob = await stageBlob(await fetchCoursewareFile(props.id), props.encoding)
    if (mine !== token) return
    src.value = URL.createObjectURL(blob)
  } catch (err) {
    if (mine === token) error.value = err instanceof Error ? err.message : String(err)
  } finally {
    if (mine === token) loading.value = false
  }
}

function release() {
  if (src.value) URL.revokeObjectURL(src.value)
  src.value = null
}

watch(() => [props.id, props.encoding], load, { immediate: true })
onBeforeUnmount(() => {
  token++
  release()
})
</script>

<template>
  <div class="stage">
    <iframe v-if="src" :key="src" class="frame" :src="src" :sandbox="STAGE_SANDBOX" allow="fullscreen" title="课件" />
    <div v-else class="state">
      <n-spin v-if="loading" size="large" />
      <n-result v-else-if="error" status="warning" title="课件打不开" :description="error">
        <template #footer>
          <n-button @click="load">再试一次</n-button>
        </template>
      </n-result>
    </div>
  </div>
</template>

<style scoped>
.stage {
  position: relative;
  width: 100%;
  height: 100%;
  background: #fff;
}
.frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}
.state {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
}
</style>
