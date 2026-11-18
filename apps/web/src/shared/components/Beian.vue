<template>
  <!-- 题目列表翻页那一行里：只露「已备案」三个字，悬停看全（用户定的）。
       注意：按备案规定 ICP 号应在首页底部直接可见，这里是用户知情后的取舍 -->
  <n-popover v-if="inline" trigger="hover" placement="top-start">
    <template #trigger>
      <span class="beian-compact">已备案</span>
    </template>
    <n-flex vertical align="start" :size="4">
      <n-text>{{ copyrightText }}</n-text>
      <n-button text @click="goCC">CC BY-NC 4.0</n-button>
      <n-button text @click="goICP">浙ICP备2023044109号-1</n-button>
      <n-button text @click="goPublicSecurity"> 浙公网安备33100402331786号 </n-button>
    </n-flex>
  </n-popover>
  <n-flex
    v-else-if="route.name === 'home' && !mergedIntoList"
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
import { useThemeVars } from 'naive-ui'
import { useBreakpoints } from 'shared/composables/breakpoints'
import { useHomeShowsPersonal } from 'shared/composables/homeView'
import { zonedYear } from 'utils/functions'

/** inline：放进题目列表翻页那一行的左边（电脑上没登录的首页），不是布局底下那条 */
const { inline = false } = defineProps<{ inline?: boolean }>()

const theme = useThemeVars()
const route = useRoute()
const { isMobile, isDesktop } = useBreakpoints()
const showsPersonal = useHomeShowsPersonal()
// 电脑上没登录的首页是题目列表，页脚已经并进它翻页那一行（list.vue），这里就不再出一条
const mergedIntoList = computed(() => isDesktop.value && !showsPersonal.value)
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
.beian {
  margin: 12px 0;
}

.beian-compact {
  font-size: 13px;
  cursor: default;
  color: v-bind('theme.textColor3');
  white-space: nowrap;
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
