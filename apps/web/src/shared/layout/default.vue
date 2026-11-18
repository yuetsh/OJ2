<script setup lang="ts">
import Beian from '../components/Beian.vue'
import Header from '../components/Header.vue'
import Login from '../components/Login.vue'
import Signup from '../components/Signup.vue'
import AchievementToast from '../components/AchievementToast.vue'
import LessonUpdateNotice from '../components/LessonUpdateNotice.vue'
import Mascot from '../components/Mascot.vue'
import { useBreakpoints } from 'shared/composables/breakpoints'
import { useAchievementStore } from 'shared/store/achievement'
import { useUserStore } from 'shared/store/user'

const achievementStore = useAchievementStore()
const userStore = useUserStore()
const route = useRoute()
// 看板娘只在电脑上出现：手机屏幕窄，底下还有题目页的操作栏，一个看板娘就把内容挡掉一大块
const { isDesktop } = useBreakpoints()

// 拉取才是主通道：WebSocket 不是常驻连接（只在问题页且有提交监听时建连），
// 所以任何页面、任何时刻解锁的成就都靠这里补上
watch(
  () => route.path,
  () => {
    if (userStore.isAuthed) achievementStore.fetchPending()
  },
  { immediate: true },
)
</script>

<template>
  <!-- 滚动容器竖排、内容区撑满剩余高度：内容少的页面（比赛列表、班级 PK）
       页脚才会贴在底上，而不是悬在半屏 -->
  <n-layout position="absolute" content-style="display: flex; flex-direction: column; min-height: 100%">
    <n-layout-header bordered>
      <!-- 居中限宽套在外面，别用 class 传给 Header：那样 Header 就永远只能有
           一个根节点，多一个根就是 "Extraneous non-props attributes" 警告
           加样式静默丢失 -->
      <div class="header">
        <Header />
      </div>
    </n-layout-header>
    <!-- overflow 用 clip 盖掉 Naive 给的 hidden：hidden 会让它自己变成滚动容器，页面里的
         position: sticky 全都认它当参照、而它从不滚，于是一个都钉不住（公告列表、
         数据分析进度的学生详情、手机上提交列表的按天分隔行）。clip 照样裁掉溢出，但不算滚动容器 -->
    <n-layout-content style="flex: 1 0 auto; overflow: clip" content-style="padding: 16px; overflow-x: initial; max-width: 2000px; margin: 0 auto;">
      <router-view></router-view>
    </n-layout-content>
    <Login />
    <Signup />
    <AchievementToast />
    <LessonUpdateNotice />
    <Beian />
    <Mascot v-if="isDesktop" />
  </n-layout>
</template>

<style scoped>
.header {
  max-width: 2000px;
  margin-left: auto;
  margin-right: auto;
}
</style>
