<script setup lang="ts">
import { useThemeVars } from 'naive-ui'
import type { DataAnalysisListItem } from '@oj2/contract'
import { getDataAnalyses } from 'oj/api'

/** 「数据分析」列表：一节一张卡片，整张可点；登录了的显示自己做到哪（和数据标注、训练模型同一个样子） */
const theme = useThemeVars()
const dataAnalyses = ref<DataAnalysisListItem[]>([])
const loading = ref(true)

onMounted(async () => {
  try {
    dataAnalyses.value = await getDataAnalyses()
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="oj-page dataAnalysisList">
    <h1 class="title">数据分析</h1>
    <n-spin v-if="loading" size="small" />
    <n-empty v-else-if="!dataAnalyses.length" description="还没有内容" />
    <div v-else class="cards">
      <router-link v-for="d in dataAnalyses" :key="d.id" :to="{ name: 'data analysis', params: { dataAnalysisID: d.id } }" class="card">
        <div class="meta">
          <span class="sec">{{ d.stepCount }} 步</span>
          <n-tag v-if="!d.isPublic" size="small" :bordered="false" type="warning">没公开</n-tag>
        </div>
        <b class="name">{{ d.title }}</b>
        <div v-if="d.stepCount && d.passedCount === d.stepCount" class="state">
          <span class="done">全做对了</span>
        </div>
        <div v-else-if="d.passedCount" class="state">
          <span class="dots" aria-hidden="true">
            <span v-for="i in d.stepCount" :key="i" class="dot" :class="{ on: i <= d.passedCount }"></span>
          </span>
          <span class="sec">做对 {{ d.passedCount }} / {{ d.stepCount }} 步</span>
        </div>
        <div v-else class="state sec">还没开始</div>
      </router-link>
    </div>
  </div>
</template>

<style scoped>
.title {
  margin: 0 0 var(--oj-gap);
  font-size: var(--oj-fs-title);
}

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 14px;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px;
  border: 1px solid v-bind('theme.borderColor');
  border-radius: var(--oj-radius);
  background: v-bind('theme.cardColor');
  color: inherit;
  text-decoration: none;
}

.card:hover {
  border-color: v-bind('theme.primaryColorHover');
}

.meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.name {
  font-size: 17px;
  line-height: 1.5;
}

.state {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: var(--oj-fs-sec);
}

.sec {
  color: v-bind('theme.textColor3');
  font-size: var(--oj-fs-sec);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.done {
  color: v-bind('theme.primaryColor');
  font-weight: 600;
}

.dots {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.dot {
  width: 10px;
  height: 10px;
  border-radius: 5px;
  background: v-bind('theme.dividerColor');
}

.dot.on {
  background: v-bind('theme.primaryColor');
}

@media (max-width: 600px) {
  .cards {
    grid-template-columns: 1fr;
  }
}
</style>
