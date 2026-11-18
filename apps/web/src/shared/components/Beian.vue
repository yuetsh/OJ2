<template>
  <!-- 照画布「备案重设计」：题目列表翻页那一行用 B（只露「已备案」，悬停看全），其余用 A（淡字直接露）。
       注意：按备案规定 ICP 号应在首页底部直接可见，题目列表只露「已备案」是用户知情后的取舍 -->
  <n-popover v-if="inline" trigger="hover" placement="top-start">
    <template #trigger>
      <span class="beian-trigger"><Icon icon="ph:shield-check" :width="13" />已备案</span>
    </template>
    <!-- 弹出层挂在 body 上，v-bind() 的 CSS 变量传不过来，颜色走行内样式 -->
    <div class="beian-pop" :style="{ color: theme.textColor2, '--hover': theme.primaryColor }">
      <span class="copyright" :style="{ color: theme.textColor3 }">{{ copyrightText }}</span>
      <a :href="CC_URL" target="_blank" rel="noopener">CC BY-NC 4.0</a>
      <a :href="ICP_URL" target="_blank" rel="noopener">{{ ICP }}</a>
      <a :href="GA_URL" target="_blank" rel="noopener"><Icon icon="ph:shield-check" :width="13" />{{ GA }}</a>
    </div>
  </n-popover>
  <!-- 电脑一行、手机两行（版权 + CC / 两个备案号） -->
  <footer v-else-if="onBeianPage && !mergedIntoList" class="beian" :class="{ 'beian--mobile': isMobile }">
    <span class="part">
      <span>{{ copyrightText }}</span>
      <span class="dot">·</span>
      <a :href="CC_URL" target="_blank" rel="noopener">CC BY-NC 4.0</a>
    </span>
    <span v-if="!isMobile" class="dot">·</span>
    <span class="part">
      <a :href="ICP_URL" target="_blank" rel="noopener">{{ ICP }}</a>
      <span class="dot">·</span>
      <a :href="GA_URL" target="_blank" rel="noopener"><Icon icon="ph:shield-check" :width="13" />{{ GA }}</a>
    </span>
  </footer>
</template>
<script lang="ts" setup>
import { Icon } from '@iconify/vue'
import { useThemeVars } from 'naive-ui'
import { useBreakpoints } from 'shared/composables/breakpoints'
import { useHomeShowsPersonal } from 'shared/composables/homeView'
import { zonedYear } from 'utils/functions'

/** inline：放进题目列表翻页那一行的左边（电脑上没登录的首页和 /problem），不是布局底下那条 */
const { inline = false } = defineProps<{ inline?: boolean }>()

const ICP = '浙ICP备2023044109号-1'
const GA = '浙公网安备33100402331786号'
const ICP_URL = 'https://beian.miit.gov.cn'
const GA_URL = 'https://beian.mps.gov.cn/#/query/webSearch?code=33100402331786'
const CC_URL = 'https://creativecommons.org/licenses/by-nc/4.0/deed.zh-hans'

const theme = useThemeVars()
const route = useRoute()
const { isMobile, isDesktop } = useBreakpoints()
const showsPersonal = useHomeShowsPersonal()
// 出备案的页：首页；没登录时还有 /problem —— 没登录的首页就是题目列表，点顶栏「题目」
// 进 /problem 看到的是同一张，备案不能一边有一边没有。其余页面都是干活的地方，页脚只占地方
const onBeianPage = computed(() => route.name === 'home' || (route.name === 'problems' && !showsPersonal.value))
// 电脑上题目列表把备案并进了翻页那一行（list.vue），这里就不再出一条
const listShown = computed(() => route.name === 'problems' || !showsPersonal.value)
const mergedIntoList = computed(() => isDesktop.value && listShown.value)

// 版权年份也走东八区：站内不留任何一处按浏览器时区取时间部件的代码，
// 免得下一个人照着抄
const copyrightText = `© 2022 - ${zonedYear()} 判题狗`
</script>
<style scoped>
.beian {
  display: flex;
  justify-content: center;
  align-items: center;
  flex-wrap: wrap;
  padding: 12px 8px;
  font-size: 12px;
  line-height: 20px;
  color: v-bind('theme.textColor3');
  font-variant-numeric: tabular-nums;
}

.beian--mobile {
  flex-direction: column;
}

.part {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}

.dot {
  margin: 0 6px;
  opacity: 0.6;
}

.beian a,
.beian-pop a {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: inherit;
  text-decoration: none;
}

.beian a:hover {
  color: v-bind('theme.textColor2');
}

.beian-pop a:hover {
  color: var(--hover);
}

.beian-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: v-bind('theme.textColor3');
  cursor: default;
  white-space: nowrap;
}

.beian-pop {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  font-size: 13px;
  line-height: 26px;
  font-variant-numeric: tabular-nums;
}

.beian-pop .copyright {
  font-size: 12px;
  line-height: 22px;
}
</style>
