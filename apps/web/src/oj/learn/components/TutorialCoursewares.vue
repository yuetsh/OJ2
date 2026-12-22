<script setup lang="ts">
import { Icon } from '@iconify/vue'

/** 课上讲过的课件，点了进放映页，返回时回到这一页（设计 docs/specs/2026-12-18-courseware-design.md 第 15 节） */
defineProps<{ items: { id: number; title: string }[]; label?: string }>()
const route = useRoute()
</script>

<template>
  <div class="coursewares">
    <span v-if="label" class="label">{{ label }}</span>
    <router-link
      v-for="item in items"
      :key="item.id"
      :to="{ name: 'courseware play', params: { coursewareID: item.id }, query: { from: route.fullPath } }"
      class="courseware"
    >
      <Icon icon="ph:play-circle" :width="18" class="icon" />
      <span class="name">{{ item.title }}</span>
    </router-link>
  </div>
</template>

<style scoped>
.coursewares {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.label {
  font-size: 13px;
  opacity: 0.7;
}
.courseware {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  box-sizing: border-box;
  padding: 6px 12px;
  border: 1px solid var(--learn-green-line);
  border-radius: 8px;
  background: var(--learn-green-bg);
  color: inherit;
  font-size: 14px;
  text-decoration: none;
}
.courseware:hover {
  border-color: var(--learn-green);
}
.icon {
  flex: none;
  color: var(--learn-green-text);
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
