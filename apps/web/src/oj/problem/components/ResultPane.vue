<script setup lang="ts">
import { isSqlProblem } from '@oj2/contract'
import { storeToRefs } from 'pinia'
import { useProblemStore } from 'oj/store/problem'
import { useSubmissionStore } from 'oj/store/submission'
import { useCodeStore } from 'oj/store/code'
import { useTeacherCollab } from '../composables/teacherCollab'
import { useThemeVars } from 'naive-ui'
import { parseTime } from 'utils/functions'
import ResultHeader from './ResultHeader.vue'

/**
 * 左栏「结果」页签：三段 —— 提交结果 / 运行例子 / 自己输入。
 *
 * 原来提交结果是提交按钮下面的一个浮层（n-popover），点一下外面就收起、最高 600px、
 * 盖住编辑器；运行例子是题面里每个例子旁的「测试」按钮，只给通过 / 不通过、2 秒后复位；
 * 自己输入是顶栏「自测」模式里单独的一个编辑器。现在三样都在这一个页签里，
 * 编辑器整列都在，改代码时结果就摆在旁边（见 docs/specs/2026-09-28-problem-page-redesign-design.md）。
 */

// 第一次切到「结果」时才加载：它带着 DataTable 和 Markdown 渲染，只看题不提交的人不用付
const SubmissionResult = defineAsyncComponent(() => import('./SubmissionResult.vue'))
const CompileErrorExplain = defineAsyncComponent(() => import('./CompileErrorExplain.vue'))
const SampleRunResult = defineAsyncComponent(() => import('./SampleRunResult.vue'))
const CustomRun = defineAsyncComponent(() => import('./CustomRun.vue'))
const FlowchartResult = defineAsyncComponent(() => import('./FlowchartResult.vue'))
const PeerLatest = defineAsyncComponent(() => import('./PeerLatest.vue'))

const submissionStore = useSubmissionStore()
const { submission, syntaxErrorInfo, fixRejected, resultSegment } = storeToRefs(submissionStore)
const { problem } = storeToRefs(useProblemStore())
const codeStore = useCodeStore()

/** 协作中的老师自己还没交过：先摆学生最近一次交的 */
const teacherCollab = useTeacherCollab()

const theme = useThemeVars()
const { samplesRunAt } = submissionStore.trial

type Segment = 'submit' | 'samples' | 'custom'
const notSubmitted = computed(() => !!syntaxErrorInfo.value || !!fixRejected.value)
const codeSegments = computed<{ value: Segment; label: string; time: string }[]>(() => [
  {
    value: 'submit',
    // 语法没过、改错题改多了，都是没交上去：那一段不叫「提交结果」
    label: notSubmitted.value ? '交之前检查' : '提交结果',
    time: !notSubmitted.value && submission.value?.createTime ? parseTime(submission.value.createTime, 'HH:mm') : '',
  },
  {
    value: 'samples',
    label: '运行例子',
    time: samplesRunAt.value ? parseTime(samplesRunAt.value, 'HH:mm') : '',
  },
  { value: 'custom', label: '自己输入', time: '' },
])

/** 正在画流程图：结果就是 AI 的点评，没有例子可跑 */
const drawing = computed(() => codeStore.code.language === 'Flowchart')

// 试跑走判题机，SQL 题不走那里；流程图也没得跑。这两种只留「提交结果」
const canTrial = computed(() => !problem.value || !isSqlProblem(problem.value))

const segments = computed(() => (canTrial.value ? codeSegments.value : codeSegments.value.slice(0, 1)))
/** 只有一段（SQL 题）就不摆分段了 */
const showSegments = computed(() => segments.value.length > 1)

function isActive(segment: Segment) {
  return resultSegment.value === segment
}
function pick(segment: Segment) {
  resultSegment.value = segment
}
</script>

<template>
  <FlowchartResult v-if="drawing" />
  <div v-show="!drawing" class="result-pane">
    <!-- 三个分段，带上那次结果的时间 -->
    <div v-if="showSegments" class="segments">
      <div class="segment-track" role="tablist" aria-label="结果">
        <button
          v-for="segment in segments"
          :key="segment.value"
          type="button"
          role="tab"
          class="segment"
          :class="{ active: isActive(segment.value) }"
          :aria-selected="isActive(segment.value)"
          @click="pick(segment.value)"
        >
          {{ segment.label }}<span v-if="segment.time" class="segment-time">{{ segment.time }}</span>
        </button>
      </div>
    </div>

    <!-- 提交结果用 v-show：切去看运行例子时不卸载，挂着的错误说明在编辑器里标着红 -->
    <div v-show="resultSegment === 'submit' || !canTrial">
      <template v-if="syntaxErrorInfo">
        <ResultHeader kind="warning" title="代码有语法错误，还没有交上去" />
        <CompileErrorExplain :err-info="syntaxErrorInfo" />
      </template>
      <!-- 改错题改多了（设计 5.4）：没交上去，不是一条提交 -->
      <template v-else-if="fixRejected">
        <ResultHeader kind="warning" :title="`改了 ${fixRejected.changed} 行，本题最多改 ${fixRejected.max} 行，还没有交上去`" />
        <p class="fix-note">
          <template v-if="fixRejected.split">交之前自动排版，把你改的一行拆成了两行，所以多算了。把这一行写短一点再交。</template>
          只改出错的地方。改乱了可以在「⋯」里重置代码，从头再来；改过的行在行号旁边标着蓝条。
        </p>
      </template>
      <SubmissionResult v-else-if="submission" :submission="submission" />
      <PeerLatest v-else-if="teacherCollab" />
      <n-empty v-else class="empty" description="还没有提交过。写完代码按「提交」，结果会出现在这里" />
    </div>
    <template v-if="canTrial">
      <SampleRunResult v-if="resultSegment === 'samples'" />
      <CustomRun v-else-if="resultSegment === 'custom'" />
    </template>
  </div>
</template>

<style scoped>
.result-pane {
  padding-bottom: 16px;
}

/* 设计稿「题目页观感」结果 X：浅灰底的分段按钮，选中的白底加粗（和工具栏「写代码 / 画流程图」一个样子） */
.segments {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 16px;
}

.segment-track {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 8px;
  background-color: rgba(128, 128, 128, 0.12);
}

.segment {
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: v-bind('theme.textColor2');
  font: inherit;
  font-size: 14px;
  white-space: nowrap;
  cursor: pointer;
}

.segment-time {
  margin-left: 4px;
  font-size: 12px;
  font-weight: 400;
  color: v-bind('theme.textColor3');
}

.segment.active {
  background-color: v-bind('theme.cardColor');
  color: v-bind('theme.textColor1');
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}

.empty {
  margin-top: 48px;
}

.fix-note {
  margin: 12px 0 0;
  font-size: 16px;
  line-height: 1.6;
}
</style>
