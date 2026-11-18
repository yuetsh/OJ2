<script setup lang="ts">
import { useHomeShowsPersonal } from 'shared/composables/homeView'
import { useUserStore } from 'shared/store/user'

// 两边都按需加载：没登录的访客只拿题目列表那一份，登录了的学生只拿首页那一份
const StudentHome = defineAsyncComponent(() => import('./student.vue'))
// 老师的首页单独一张（设计稿「首页重设计」HomeTeacher）：今天哪些班在上课
const TeacherHome = defineAsyncComponent(() => import('./teacher.vue'))
const ProblemList = defineAsyncComponent(() => import('oj/problem/list.vue'))

const userStore = useUserStore()

const showHome = useHomeShowsPersonal()
</script>

<template>
  <template v-if="showHome">
    <!-- 资料回来之前分不出是不是老师，先空着，免得老师先闪一下学生的首页 -->
    <TeacherHome v-if="userStore.isFinished && userStore.isTeacherOrAbove" />
    <StudentHome v-else-if="userStore.isFinished" />
  </template>
  <ProblemList v-else />
</template>
