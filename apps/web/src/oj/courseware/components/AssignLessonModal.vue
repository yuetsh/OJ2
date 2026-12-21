<script setup lang="ts">
import { LESSON_MODE_LABEL, lessonNeeds, type CoursewareLanguage, type CoursewareSection, type LessonLanguage, type LessonMode } from '@oj2/contract'
import { setClassLesson } from 'oj/api'
import ClassSelect from 'shared/components/ClassSelect.vue'
import { errorMessage } from 'utils/api'
import { classLabel } from 'utils/classes'
import { LANGUAGE_SHOW_VALUE, STORAGE_KEY } from 'utils/constants'
import storage from 'utils/storage'

/**
 * 「布置本节题目」（设计第 11 节）：把这一节挂的题发成课堂任务，目录页和放映页都用它。
 * 发的是今天**新开的一节**（PUT /task/lesson 带 newLesson），不改今天已经布置的；
 * 学生那边「班里在做」认最新的一节，所以看到的就是刚发的这几道。
 * 班级记住上次选的，语言默认跟教材，题默认全选、可以去掉几道。
 * 发的时候带上是哪一节，任务页和目录上就能看出这节课是从哪发的、这一节发给过哪些班（设计第 12 节）。
 */
const props = defineProps<{
  section: CoursewareSection
  bookLanguage: CoursewareLanguage
}>()
const show = defineModel<boolean>('show', { required: true })
/** 发成功了，目录要重新拉一遍（「发给过哪些班」跟着变） */
const emit = defineEmits<{ sent: [] }>()
const message = useMessage()
const router = useRouter()

const LESSON_LANGUAGES: LessonLanguage[] = ['Python', 'C', 'C++', 'SQL']
const BOOK_LANGUAGE: Record<CoursewareLanguage, LessonLanguage> = { c: 'C', python: 'Python' }
const languageOptions = LESSON_LANGUAGES.map((value) => ({ label: LANGUAGE_SHOW_VALUE[value], value }))
const modeOptions = (['code', 'both', 'flowchart'] as const).map((value) => ({ label: LESSON_MODE_LABEL[value], value }))

const className = ref<string | null>(null)
const mode = ref<LessonMode>('code')
const language = ref<LessonLanguage>('Python')
const needsCode = computed(() => lessonNeeds(mode.value).code)
const chosen = ref<string[]>([])
const saving = ref(false)
/** 发成功之后换成「去看进度」 */
const sentTo = ref<string | null>(null)

// immediate：目录页是选好节、打开弹框的同一下才挂上这个组件的，挂上时 show 已经是 true
watch(
  show,
  (open) => {
    if (!open) return
    const last = storage.get(STORAGE_KEY.COURSEWARE_CLASS)
    className.value = typeof last === 'string' ? last : null
    mode.value = 'code'
    language.value = BOOK_LANGUAGE[props.bookLanguage]
    chosen.value = props.section.problems.map((p) => p.displayId)
    sentTo.value = null
  },
  { immediate: true },
)

const ready = computed(() => !!className.value && chosen.value.length > 0)
/** 选的这个班最近一次从这一节发是哪天：发过的提醒一句，免得给同一个班重复发 */
const sentBefore = computed(() => props.section.assigned.find((a) => a.className === className.value)?.day ?? null)

async function assign() {
  if (!ready.value) return
  saving.value = true
  // 按节里的顺序发，不按勾的先后
  const ids = props.section.problems.map((p) => p.displayId).filter((id) => chosen.value.includes(id))
  try {
    await setClassLesson(className.value!, ids, needsCode.value ? language.value : null, mode.value, null, props.section.id)
    storage.set(STORAGE_KEY.COURSEWARE_CLASS, className.value)
    sentTo.value = className.value
    emit('sent')
  } catch (err) {
    message.error(errorMessage(err))
  } finally {
    saving.value = false
  }
}

function openTask() {
  const target = sentTo.value
  show.value = false
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  router.push({ name: 'task', query: target ? { className: target } : {} })
}
</script>

<template>
  <!-- 放映页盖在 z-index 3000 上，弹框要比它高 -->
  <n-modal
    v-model:show="show"
    preset="card"
    :title="`布置题目 · ${section.title}`"
    :bordered="false"
    :z-index="3100"
    :style="{ width: 'min(520px, calc(100vw - 32px))' }"
  >
    <n-result v-if="sentTo" status="success" :title="`已经发给 ${classLabel(sentTo)}`" size="small">
      <template #footer>
        <div class="foot">
          <n-button @click="show = false">接着讲</n-button>
          <n-button type="primary" @click="openTask">去看进度</n-button>
        </div>
      </template>
    </n-result>
    <template v-else>
      <n-form label-placement="left" label-width="64">
        <n-form-item label="班级">
          <div class="classPick">
            <ClassSelect v-model:value="className" :no-class="false" placeholder="选择班级" />
            <n-text v-if="sentBefore" type="warning" class="sentBefore">这个班 {{ sentBefore.slice(5) }} 已经发过这一节</n-text>
          </div>
        </n-form-item>
        <n-form-item label="做什么">
          <div class="row">
            <n-select v-model:value="mode" :options="modeOptions" class="select" />
            <n-select v-if="needsCode" v-model:value="language" :options="languageOptions" aria-label="用什么语言写" class="select" />
          </div>
        </n-form-item>
        <n-form-item label="题目">
          <n-checkbox-group :value="chosen" @update:value="(v) => (chosen = v.map(String))">
            <div class="problems">
              <n-checkbox v-for="p in section.problems" :key="p.id" :value="p.displayId">
                <span class="problemId">{{ p.displayId }}</span>
                {{ p.title }}
              </n-checkbox>
            </div>
          </n-checkbox-group>
        </n-form-item>
      </n-form>
      <div class="foot">
        <n-button @click="show = false">取消</n-button>
        <n-button type="primary" :disabled="!ready" :loading="saving" @click="assign">
          {{ chosen.length ? `布置这 ${chosen.length} 道` : '布置' }}
        </n-button>
      </div>
    </template>
  </n-modal>
</template>

<style scoped>
.classPick {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
}
.sentBefore {
  font-size: 13px;
}
.row {
  display: flex;
  gap: 8px;
  width: 100%;
}
.select {
  flex: 1;
}
.problems {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.problemId {
  margin-right: 6px;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
}
.foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
