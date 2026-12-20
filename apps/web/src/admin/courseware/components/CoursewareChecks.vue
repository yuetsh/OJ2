<script setup lang="ts">
import type { AdminCourseware } from '@oj2/contract'

/**
 * 上传时的检查结果（设计 5.1 引用检查、5.3 降级与兼容检测）。`compact` 是课件库表格里那一排小标签，
 * 不带是完整的一份（上传完当场给、点标签看详情）。都只是提示：有问题的课件照样能放，在新浏览器上不受影响。
 */
const props = defineProps<{ courseware: AdminCourseware; compact?: boolean }>()

const compatIssues = computed(() => props.courseware.compat.issues.filter((i) => i.kind !== 'syntax'))
const syntaxIssues = computed(() => props.courseware.compat.issues.filter((i) => i.kind === 'syntax'))
const downlevel = computed(() => props.courseware.downlevel)
const refs = computed(() => props.courseware.refs)
const clean = computed(
  () => !compatIssues.value.length && !syntaxIssues.value.length && !refs.value.external.length && !refs.value.relative.length && !downlevel.value.failedBlocks,
)

const changes = computed(() => {
  const parts: string[] = []
  if (downlevel.value.changedBlocks) parts.push(`改了 ${downlevel.value.changedBlocks} 段 CSS`)
  if (downlevel.value.viewportUnits) parts.push(`其中 ${downlevel.value.viewportUnits} 处 dvh / svh 换成了 vh`)
  return parts.join('，')
})
</script>

<template>
  <div v-if="compact" class="tags">
    <n-tag v-if="compatIssues.length" size="small" :bordered="false" type="warning">Chrome 105 可能不正常</n-tag>
    <n-tag v-if="syntaxIssues.length" size="small" :bordered="false" type="error">脚本有语法错误</n-tag>
    <n-tag v-if="refs.external.length" size="small" :bordered="false" type="warning">外链 {{ refs.external.length }}</n-tag>
    <n-tag v-if="refs.relative.length" size="small" :bordered="false" type="error">缺文件 {{ refs.relative.length }}</n-tag>
    <n-tag v-if="downlevel.changedBlocks" size="small" :bordered="false" type="info">已降级</n-tag>
    <n-tag v-if="clean && !downlevel.changedBlocks" size="small" :bordered="false" type="success">没问题</n-tag>
  </div>

  <div v-else class="report">
    <n-alert v-if="clean" type="success" :bordered="false" title="没查出问题">
      {{ changes ? `为了在机房 Chrome 105 上正常显示，${changes}。` : '不用改动，原样放映。' }}
      上课前还是在后台预览一遍：内容自己的问题（比如点了没反应）查不出来。
    </n-alert>
    <template v-else>
      <n-alert v-if="changes" type="info" :bordered="false" title="已经自动降级">为了在机房 Chrome 105 上正常显示，{{ changes }}。原文件也留着。</n-alert>

      <n-alert v-if="compatIssues.length" type="warning" :bordered="false" title="在机房 Chrome 105 上可能不正常">
        下面这些写法降级不了。在新浏览器上不受影响；放映时如果用的是旧浏览器，放映页会提醒。想彻底解决，让 AI 按「课件要求」重写这几处。
        <ul class="list">
          <li v-for="issue in compatIssues" :key="issue.feature">
            <b>{{ issue.feature }}</b
            >（要 Chrome {{ issue.minChrome }}，{{ issue.count }} 处）<span class="where">{{ issue.where }}</span>
          </li>
        </ul>
      </n-alert>

      <n-alert v-if="syntaxIssues.length" type="error" :bordered="false" title="脚本有语法错误">
        在哪个浏览器上这段脚本都跑不起来，和浏览器新旧无关，是课件内容本身的问题。
        <ul class="list">
          <li v-for="issue in syntaxIssues" :key="issue.feature + issue.where">
            <code>{{ issue.feature }}</code> <span class="where">{{ issue.where }}</span>
          </li>
        </ul>
      </n-alert>

      <n-alert v-if="refs.external.length" type="warning" :bordered="false" title="引用了外网">
        机房出不了外网，这些东西在机房加载不到，页面可能白屏或者缺东西。在服务器上能放，不代表在机房能放。
        <ul class="list">
          <li v-for="ref in refs.external" :key="ref">
            <code>{{ ref }}</code>
          </li>
        </ul>
      </n-alert>

      <n-alert v-if="refs.relative.length" type="error" :bordered="false" title="引用了没传上来的文件">
        这原本是一个文件夹，只传了其中的 HTML，这些文件在哪边都找不到。让 AI 把它们内联进同一个 HTML 再传。
        <ul class="list">
          <li v-for="ref in refs.relative" :key="ref">
            <code>{{ ref }}</code>
          </li>
        </ul>
      </n-alert>

      <n-alert v-if="downlevel.failedBlocks" type="default" :bordered="false" title="有 CSS 解析不了">
        {{ downlevel.failedBlocks }} 段 CSS 解析失败，原样留着、没有降级，多半是课件自己的 CSS 写错了。
      </n-alert>
    </template>
    <n-text v-if="courseware.compat.skippedScripts" depth="3" class="note">有 {{ courseware.compat.skippedScripts }} 段脚本太大，没有检查。</n-text>
    <n-text depth="3" class="note">藏在脚本字符串、JSON 里的网页和 CSS 查不到，JS 的新接口也查不到：检查没报问题不等于一定没问题。</n-text>
  </div>
</template>

<style scoped>
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.report {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.list {
  margin: 6px 0 0;
  padding-left: 20px;
}
.list code {
  word-break: break-all;
}
.where {
  margin-left: 6px;
  opacity: 0.7;
}
.note {
  font-size: 12px;
}
</style>
