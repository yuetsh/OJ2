<script setup lang="ts">
/** 后台「课件」两页之间切换：课件库 / 教材与目录 */
const route = useRoute()
const TABS = [
  { name: 'admin courseware list', label: '课件库' },
  { name: 'admin courseware books', label: '教材与目录' },
]
</script>

<template>
  <n-button-group size="small">
    <n-button
      v-for="tab in TABS"
      :key="tab.name"
      :type="route.name === tab.name ? 'primary' : 'default'"
      :secondary="route.name === tab.name"
      @click="$router.push({ name: tab.name })"
    >
      {{ tab.label }}
    </n-button>
  </n-button-group>
</template>
