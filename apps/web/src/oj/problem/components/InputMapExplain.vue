<script setup lang="ts">
import { useThemeVars } from 'naive-ui'
import { useCodeStore } from 'oj/store/code'
import { applyFixes, currentCode } from 'oj/problem/utils/errorMark'
import type { InputDiagnosis } from 'oj/problem/utils/inputMap'
import SectionHead from './SectionHead.vue'

/**
 * 输入读错了的对照图（诊断在 utils/inputMap.ts）：左边例子输入的每一行，右边读它的那个 input()，
 * 对不上的那一行标红；下面是改好的那几行，「照这样改」直接换进编辑器（Ctrl+Z 能撤回）。
 *
 * 一行里的几个值拆成一个个小格子摆：「100 70」是两个数，一眼数得出来，比写一句「一行里有好几个数」好懂。
 */
const props = defineProps<{
  diag: InputDiagnosis
  /** 诊断用的那份代码（提交的、试跑的）：编辑器里那几行还和它一样，才给「照这样改」 */
  code: string
}>()

const codeStore = useCodeStore()
const theme = useThemeVars()

/** 「第 1～2 行换成这样」：并成一行的时候，学生要知道第 2 行也一起没了 */
const fixHead = computed(() => {
  const fix = props.diag.fix
  if (!fix) return ''
  return fix.from === fix.to ? `第 ${fix.from} 行改成这样` : `第 ${fix.from}～${fix.to} 行换成这样`
})

const fixLines = computed(() => {
  const fix = props.diag.fix
  return fix ? fix.lines.map((text, i) => ({ no: fix.from + i, text })) : []
})

/** 编辑器里第 from～to 行现在的样子还和诊断时一样：学生已经自己改过了就不替他改 */
function editorRange(code: string) {
  const fix = props.diag.fix
  if (!fix) return null
  const was = props.code.split('\n').slice(fix.from - 1, fix.to)
  const lines = code.split('\n')
  const now = lines.slice(fix.from - 1, fix.to)
  if (now.length !== was.length || now.some((line, i) => line.trimEnd() !== was[i]!.trimEnd())) return null
  const from = lines.slice(0, fix.from - 1).reduce((sum, line) => sum + line.length + 1, 0)
  const to = from + now.join('\n').length
  return { from, to }
}

const applied = ref(false)
watch(
  () => props.diag,
  () => (applied.value = false),
)
const canApply = computed(() => !applied.value && !!editorRange(codeStore.code.value))

function apply() {
  const code = currentCode()
  const range = code === null ? null : editorRange(code)
  if (!range || !props.diag.fix) return
  if (applyFixes([{ ...range, insert: props.diag.fix.lines.join('\n') }])) applied.value = true
}
</script>

<template>
  <div class="explain-section">
    <SectionHead icon="problem" tone="amber">输入没读对</SectionHead>
    <p class="lead">{{ diag.title }}</p>
    <p v-if="diag.detail" class="explain">{{ diag.detail }}</p>

    <div class="map">
      <div class="head">{{ diag.source.label }}</div>
      <div />
      <div class="head">你的代码</div>
      <template v-for="(row, i) in diag.rows" :key="i">
        <div class="cell in" :class="{ bad: row.bad, missing: row.inputLine === null }">
          <template v-if="row.inputLine !== null">
            <span class="no">{{ row.inputLine }}</span>
            <span class="tokens">
              <span v-for="(token, j) in row.tokens" :key="j" class="token" v-text="token" />
              <span v-if="!row.tokens.length" class="blank">（空行）</span>
            </span>
          </template>
          <span v-else class="blank">{{ row.wantLine ? `（没有第 ${row.wantLine} 行）` : '（没有输入）' }}</span>
          <span v-if="row.note && row.inputLine !== null" class="note">{{ row.note }}</span>
        </div>
        <div class="arrow" :class="{ bad: row.bad }">→</div>
        <div class="cell code" :class="{ bad: row.bad, missing: row.codeLine === null }">
          <template v-if="row.codeLine !== null">
            <span class="no">{{ row.codeLine }}</span>
            <pre v-text="row.code.trim()" />
          </template>
          <span v-else class="blank">（没有 input() 读这一行）</span>
        </div>
      </template>
    </div>

    <template v-if="fixLines.length">
      <div class="fix-head">{{ fixHead }}</div>
      <div class="cell code ok">
        <div class="fix-lines">
          <div v-for="line in fixLines" :key="line.no" class="fix-line">
            <span class="no">{{ line.no }}</span>
            <pre v-text="line.text" />
          </div>
        </div>
      </div>
      <div class="actions">
        <n-button v-if="canApply" type="primary" secondary @click="apply">照这样改</n-button>
        <span v-else-if="applied" class="done">改好了，再运行一下试试。不想要的话按 Ctrl+Z 撤回</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.explain-section {
  display: flex;
  flex-direction: column;
}

/* 小节标题不换行（SectionHead 是给短标题的），说清楚哪里错的那一句放在下面，正文大小加粗 */
.lead {
  margin: 0 0 4px;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.7;
}

.explain {
  margin: 0 0 12px;
  font-size: 15px;
  line-height: 1.7;
  color: v-bind('theme.textColor2');
}

/* 三列：输入那一行 → 读它的代码。窄的时候两边各自换行，不并成一列（箭头就是要横着连） */
.map {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 22px minmax(0, 1fr);
  gap: 6px 4px;
  align-items: stretch;
}

.head,
.fix-head {
  font-size: 13px;
  color: v-bind('theme.textColor3');
}

.fix-head {
  margin: 14px 0 6px;
}

.cell {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  padding: 5px 10px;
  border-radius: 6px;
  font-family: Consolas, Monaco, monospace;
  font-size: 16px;
  line-height: 24px;
  background-color: rgba(128, 128, 128, 0.07);
  border: 1px solid rgba(128, 128, 128, 0.14);
}

.cell.bad {
  background-color: rgba(208, 48, 80, 0.06);
  border-color: rgba(208, 48, 80, 0.4);
}

.cell.missing {
  background: none;
  border-style: dashed;
}

.cell.ok {
  display: block;
  background-color: rgba(24, 160, 88, 0.08);
  border-color: rgba(24, 160, 88, 0.3);
}

.no {
  flex: none;
  min-width: 1em;
  text-align: right;
  font-weight: 700;
  opacity: 0.45;
}

.bad .no {
  color: #d03050;
  opacity: 1;
}

.ok .no {
  color: #18a058;
  opacity: 1;
}

pre {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font: inherit;
  white-space: pre-wrap;
  word-break: break-all;
}

/* 一个值一个小格子：几个值、中间是空格，一眼看得出来 */
.tokens {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  flex: 1 1 auto;
  min-width: 0;
}

.token {
  max-width: 100%;
  padding: 0 5px;
  border-radius: 4px;
  background-color: rgba(128, 128, 128, 0.14);
  white-space: pre;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bad .token {
  background-color: rgba(208, 48, 80, 0.14);
}

.note {
  flex: none;
  align-self: center;
  font-family: system-ui, sans-serif;
  font-size: 13px;
  line-height: 20px;
  padding: 0 6px;
  border-radius: 10px;
  white-space: nowrap;
  color: #fff;
  background-color: #8a8a8a;
}

.bad .note {
  background-color: #d03050;
}

.blank {
  font-family: system-ui, sans-serif;
  font-size: 14px;
  opacity: 0.6;
}

.arrow {
  align-self: center;
  text-align: center;
  font-size: 18px;
  opacity: 0.45;
}

.arrow.bad {
  color: #d03050;
  opacity: 1;
  font-weight: 700;
}

.fix-line {
  display: flex;
  gap: 10px;
}

.actions {
  margin-top: 10px;
}

.done {
  font-size: 14px;
  opacity: 0.75;
}
</style>
