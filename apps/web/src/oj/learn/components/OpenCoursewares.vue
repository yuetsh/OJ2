<script setup lang="ts">
import type { OpenCoursewareSection } from '@oj2/contract'
import TutorialCoursewares from './TutorialCoursewares.vue'

/**
 * 自学首页的「课堂课件」：老师打开了「学生可看」的，按教材的章列。
 * 平时只露最后一章（多半就是最近在讲的），别把下面的课程地图挤没了；要看前面的点「全部」。
 */
const props = defineProps<{ sections: OpenCoursewareSection[] }>()

const chapters = computed(() => {
  const list: { key: string; book: string; title: string; items: { id: number; title: string }[] }[] = []
  for (const s of props.sections) {
    const key = `${s.bookName}/${s.chapterTitle}`
    const last = list[list.length - 1]
    if (last?.key === key) last.items.push(...s.items)
    else list.push({ key, book: s.bookName, title: s.chapterTitle, items: [...s.items] })
  }
  return list
})
const manyBooks = computed(() => new Set(chapters.value.map((c) => c.book)).size > 1)
const count = computed(() => chapters.value.reduce((n, c) => n + c.items.length, 0))
const all = ref(false)
const shown = computed(() => (all.value ? chapters.value : chapters.value.slice(-1)))
</script>

<template>
  <section class="open">
    <div class="head">
      <h2 class="title">课堂课件</h2>
      <n-button v-if="chapters.length > 1" text size="small" @click="all = !all">{{ all ? '收起' : `全部 ${count} 个` }}</n-button>
    </div>
    <div v-for="c in shown" :key="c.key" class="chapter">
      <div class="chapterTitle">{{ manyBooks ? `${c.book} · ${c.title}` : c.title }}</div>
      <TutorialCoursewares :items="c.items" />
    </div>
  </section>
</template>

<style scoped>
.open {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 20px 18px;
  border: 1px solid var(--learn-line);
  border-radius: 8px;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.title {
  margin: 0;
  font-size: 16px;
}
.chapterTitle {
  margin-bottom: 8px;
  font-size: 13px;
  opacity: 0.7;
}
</style>
