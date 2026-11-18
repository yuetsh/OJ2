<template>
  <n-flex
    v-if="route.name === 'home'"
    justify="center"
    align="center"
    :size="isMobile ? 4 : 'medium'"
    :wrap="false"
    class="beian"
    :class="{ 'beian--mobile': isMobile }"
  >
    <n-flex justify="center" align="center" :size="isMobile ? 4 : 'small'">
      <n-text>{{ copyrightText }}</n-text>
      <n-button text @click="goCC">CC BY-NC 4.0</n-button>
    </n-flex>
    <template v-if="!isMobile">
      <n-button text @click="goICP">浙ICP备2023044109号-1</n-button>
      <n-button text @click="goPublicSecurity"> 浙公网安备33100402331786号 </n-button>
    </template>
  </n-flex>
</template>
<script lang="ts" setup>
import { useBreakpoints } from 'shared/composables/breakpoints'
import { zonedYear } from 'utils/functions'

const route = useRoute()
const { isMobile } = useBreakpoints()
// 版权与备案只在首页出现：其余页面都是干活的地方，页脚只占地方

// 版权年份也走东八区：站内不留任何一处按浏览器时区取时间部件的代码，
// 免得下一个人照着抄
const currentYear = zonedYear()
const copyrightText = `© 2022 - ${currentYear} 判题狗 保留所有权利`

function goICP() {
  window.open('https://beian.miit.gov.cn', '_blank')
}

function goCC() {
  window.open('https://creativecommons.org/licenses/by-nc/4.0/deed.zh-hans', '_blank')
}

function goPublicSecurity() {
  window.open('https://beian.mps.gov.cn/#/query/webSearch?code=33100402331786', '_blank')
}
</script>
<style scoped>
/* 高度定死：没登录的首页（题目列表）按「一屏减掉页脚」排，页脚多出零点几像素整页就又能滚了 */
.beian {
  height: 22px;
  margin: 12px 0;
}

.beian--mobile {
  font-size: 12px;
  max-width: 100%;
  overflow-x: auto;
  padding: 0 8px;
}

.beian--mobile :deep(.n-button__content),
.beian--mobile :deep(.n-text) {
  font-size: 12px;
}
</style>
