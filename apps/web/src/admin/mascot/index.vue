<script setup lang="ts">
import type { AdminMascotStats, MASCOT_PLAY_KEYS, MASCOT_SPEECH_GROUPS } from '@oj2/contract'
import { useRouteQuery } from '@vueuse/router'
import { BarElement, CategoryScale, Chart as ChartJS, LinearScale, Tooltip } from 'chart.js'
import { useThemeVars } from 'naive-ui'
import { Bar } from 'vue-chartjs'
import PageHeader from 'admin/components/PageHeader.vue'
import UserName from 'shared/components/UserName.vue'
import { useChartTheme } from 'shared/composables/chartTheme'
import { rgba } from 'shared/composables/tone'
import { mistakeName } from 'shared/mascot/mistakes'
import { MASCOT_POSES, poseUrl, type MascotPose } from 'shared/mascot/poses'
import { periodRange, type Period } from 'oj/statistics/period'
import { classLabel } from 'utils/classes'
import { getMascotStats } from '../api'

/**
 * 后台「小鲸鱼」：学生拿看板娘干什么、她说的话有没有人理、她指出过哪些错、各班碰她多不多、
 * 跟她最熟的是谁。以前这些都是临时连库写 SQL 看的（调她说话的频率、加玩法都是照这么看出来的数定的）。
 * 只算学生，口径在后端 routes/admin/mascot.ts 顶上。
 */
ChartJS.register(BarElement, CategoryScale, LinearScale, Tooltip)

const theme = useThemeVars()
const { chartKey } = useChartTheme()

const PERIODS: { label: string; value: Period }[] = [
  { label: '最近 7 天', value: '7d' },
  { label: '最近 30 天', value: '30d' },
  { label: '全部', value: 'all' },
]
const period = useRouteQuery<string>('period', '30d', { mode: 'replace' })

const stats = ref<AdminMascotStats | null>(null)
const loading = ref(false)
async function load() {
  loading.value = true
  try {
    stats.value = await getMascotStats({ start: periodRange(period.value as Period, null).start })
  } finally {
    loading.value = false
  }
}
watch(period, load)
onMounted(load)

const PLAY_LABELS: Record<(typeof MASCOT_PLAY_KEYS)[number], string> = {
  open: '点开她',
  action: '按她给的按钮',
  pat: '摸头',
  pester: '连着点到她烦',
  sulk: '点到她背过身',
  move: '拖着走',
  peek: '藏到边上',
  fling: '甩出去',
  shake: '拎着摇',
  tickle: '挠痒',
  feed: '喂小鱼干',
  dress: '换衣服',
  answer: '回答她的问题',
}
const SPEECH_LABELS: Record<(typeof MASCOT_SPEECH_GROUPS)[number], string> = {
  cheer: '做对了夸',
  help: '卡住时出主意',
  chat: '闲聊',
  ask: '问同学问题',
  daily: '每天一道',
  collect: '图鉴奖励、成就',
}

function percent(part: number, whole: number) {
  return whole ? Math.round((part / whole) * 100) : 0
}
const n = (value: number) => value.toLocaleString('zh-CN')

const play = computed(() => new Map((stats.value?.plays ?? []).map((row) => [row.key, row])))

const tiles = computed(() => {
  const s = stats.value
  if (!s) return []
  const opens = play.value.get('open')
  const said = s.speech.reduce((sum, row) => sum + row.said, 0)
  const answered = s.speech.reduce((sum, row) => sum + row.answered, 0)
  return [
    { label: '碰过她的学生', value: `${n(s.touched)} 人`, note: `交过题的 ${n(s.active)} 人` },
    {
      label: '点开她',
      value: `${n(opens?.count ?? 0)} 次`,
      note: opens?.users ? `点过的人平均 ${Math.round(opens.count / opens.users)} 次` : '',
    },
    { label: '她主动说话', value: `${n(said)} 次`, note: `1 分钟内有人理 ${percent(answered, said)}%` },
    { label: '喂小鱼干', value: `${n(play.value.get('feed')?.count ?? 0)} 条`, note: `换衣服 ${n(play.value.get('dress')?.count ?? 0)} 次` },
  ]
})

/** 每天碰过她的学生。悬停看那天交过题的有几个人 */
const dailyData = computed(() => {
  const daily = stats.value?.daily ?? []
  return {
    labels: daily.map((d) => d.day.slice(5)),
    datasets: [
      {
        data: daily.map((d) => d.touched),
        backgroundColor: rgba(theme.value.primaryColor, 0.55),
        hoverBackgroundColor: theme.value.primaryColor,
        borderRadius: 3,
        maxBarThickness: 22,
      },
    ],
  }
})
const dailyOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      callbacks: {
        label: (ctx: { parsed: { y: number | null }; dataIndex: number }) => {
          const active = stats.value?.daily[ctx.dataIndex]?.active ?? 0
          return `碰过她 ${ctx.parsed.y ?? 0} 人 · 交过题 ${active} 人`
        },
      },
    },
  },
  scales: {
    x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 10 } },
    y: { beginAtZero: true, ticks: { precision: 0 } },
  },
}))

/** 学生拿她干什么：条按人数占碰过她的学生多少 */
const plays = computed(() => {
  const s = stats.value
  if (!s) return []
  return s.plays.map((row) => ({ ...row, label: PLAY_LABELS[row.key], width: percent(row.users, s.touched) }))
})

/** 她说的话：条是 1 分钟内有人理的比例 */
const speech = computed(() =>
  (stats.value?.speech ?? [])
    .filter((row) => row.said)
    .map((row) => ({ ...row, label: SPEECH_LABELS[row.group], rate: percent(row.answered, row.said) }))
    .sort((a, b) => b.said - a.said),
)

/** 她指出的错：几种 situation 说的是同一种错，按名字合并，人数按人去重 */
const mistakes = computed(() => {
  const merged = new Map<string, { users: Set<number>; count: number }>()
  for (const row of stats.value?.mistakes ?? []) {
    const name = mistakeName(row.situation)
    if (!name) continue
    const it = merged.get(name) ?? { users: new Set<number>(), count: 0 }
    it.users.add(row.userId)
    it.count += row.count
    merged.set(name, it)
  }
  const list = [...merged.entries()].map(([name, it]) => ({ name, users: it.users.size, count: it.count }))
  const top = Math.max(1, ...list.map((it) => it.users))
  return list.sort((a, b) => b.users - a.users || b.count - a.count).map((it) => ({ ...it, width: percent(it.users, top) }))
})

const buttons = computed(() => {
  const list = stats.value?.buttons ?? []
  const top = Math.max(1, ...list.map((it) => it.count))
  return list.map((it) => ({ ...it, width: percent(it.count, top) }))
})

function outfitUrl(outfit: string) {
  return poseUrl(outfit as MascotPose)
}
</script>

<template>
  <PageHeader title="小鲸鱼">
    <template #actions>
      <div class="seg">
        <button v-for="option in PERIODS" :key="option.value" type="button" :class="{ on: period === option.value }" @click="period = option.value">
          {{ option.label }}
        </button>
      </div>
    </template>
  </PageHeader>

  <n-spin :show="loading">
    <template v-if="stats">
      <div class="tiles">
        <div v-for="tile in tiles" :key="tile.label" class="tile">
          <span class="muted">{{ tile.label }}</span>
          <b>{{ tile.value }}</b>
          <span class="muted">{{ tile.note }}</span>
        </div>
      </div>

      <section class="card">
        <div class="head">每天碰过她的学生</div>
        <div class="chart">
          <Bar :key="chartKey" :data="dailyData" :options="dailyOptions" />
        </div>
      </section>

      <div class="grid">
        <section class="card">
          <div class="head">学生拿她干什么</div>
          <div v-for="row in plays" :key="row.key" class="row">
            <span class="name">{{ row.label }}</span>
            <span class="track"><span :style="{ width: `${row.width}%` }" /></span>
            <span class="num">{{ row.users }} 人</span>
            <span class="num muted">{{ n(row.count) }} 次</span>
          </div>
        </section>

        <section class="card">
          <div class="head">她主动说的话</div>
          <div class="row labels muted">
            <span class="name" />
            <span>1 分钟内有人理</span>
            <span class="num">说了</span>
            <span class="num">对几人</span>
          </div>
          <div v-for="row in speech" :key="row.group" class="row">
            <span class="name">{{ row.label }}</span>
            <span class="rate">
              <span class="track"><span :style="{ width: `${row.rate}%` }" /></span>
              <span class="num">{{ row.rate }}%</span>
            </span>
            <span class="num">{{ n(row.said) }} 次</span>
            <span class="num muted">{{ row.users }} 人</span>
          </div>

          <div class="head sub">点开时按得最多的按钮</div>
          <div v-for="row in buttons" :key="row.label" class="row">
            <span class="name">{{ row.label }}</span>
            <span class="track"><span :style="{ width: `${row.width}%` }" /></span>
            <span class="num">{{ n(row.count) }} 次</span>
            <span class="num muted">{{ row.users }} 人</span>
          </div>
          <p v-if="!buttons.length" class="muted empty">没人按过</p>
        </section>

        <section class="card">
          <div class="head">她指出的代码错误</div>
          <div v-for="row in mistakes" :key="row.name" class="row">
            <span class="name wide">{{ row.name }}</span>
            <span class="track"><span :style="{ width: `${row.width}%` }" /></span>
            <span class="num">{{ row.users }} 人</span>
            <span class="num muted">{{ n(row.count) }} 次</span>
          </div>
          <p v-if="!mistakes.length" class="muted empty">还没指出过</p>
        </section>

        <section class="card">
          <div class="head">换过的衣服</div>
          <div v-if="stats.outfits.length" class="outfits">
            <div v-for="row in stats.outfits" :key="row.outfit" class="outfit">
              <img :src="outfitUrl(row.outfit)" alt="" loading="lazy" />
              <span class="num">{{ row.users }} 人</span>
              <span class="num muted">{{ row.count }} 次</span>
            </div>
          </div>
          <p v-else class="muted empty">没人换过</p>
        </section>

        <section class="card">
          <div class="head">各班</div>
          <table>
            <thead>
              <tr class="muted">
                <th>班级</th>
                <th class="num">交过题</th>
                <th class="num">碰过她</th>
                <th class="num">点开</th>
                <th class="num">喂了</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in stats.classes" :key="row.className ?? ''">
                <td class="nowrap">{{ classLabel(row.className) }}</td>
                <td class="num">{{ row.active }} 人</td>
                <td class="num">{{ row.touched }} 人</td>
                <td class="num">{{ n(row.opens) }} 次</td>
                <td class="num">{{ row.fed }} 条</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="card">
          <div class="head">跟她最熟的同学</div>
          <table>
            <thead>
              <tr class="muted">
                <th>学生</th>
                <th class="num">来了几天</th>
                <th class="num">点开</th>
                <th class="num">摸头</th>
                <th class="num">喂了</th>
                <th class="num">见过的样子</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in stats.regulars" :key="row.username">
                <td class="who">
                  <a :href="`/user?name=${encodeURIComponent(row.username)}`" target="_blank" class="link">
                    <UserName :username="row.username" :class-name="row.className" short-class />
                  </a>
                </td>
                <td class="num">{{ row.days }} 天</td>
                <td class="num">{{ row.opens }}</td>
                <td class="num">{{ row.pats }}</td>
                <td class="num">{{ row.fed }}</td>
                <td class="num">{{ row.poses }} / {{ MASCOT_POSES.length }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="!stats.regulars.length" class="muted empty">还没人碰过她</p>
        </section>
      </div>
    </template>
    <div v-else class="placeholder" />
  </n-spin>
</template>

<style scoped>
.seg {
  display: flex;
}

.seg button {
  height: 32px;
  padding: 0 12px;
  margin-left: -1px;
  border: 1px solid v-bind('theme.borderColor');
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

.seg button:first-child {
  margin-left: 0;
  border-radius: 4px 0 0 4px;
}

.seg button:last-child {
  border-radius: 0 4px 4px 0;
}

.seg button.on {
  position: relative;
  border-color: v-bind('theme.primaryColor');
  color: v-bind('theme.primaryColor');
  font-weight: 600;
}

.muted {
  color: v-bind('theme.textColor3');
}

.tiles {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 18px;
}

.tile {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid v-bind('theme.dividerColor');
  font-size: 13px;
}

.tile b {
  font-size: 24px;
  font-variant-numeric: tabular-nums;
}

.card {
  min-width: 0;
  margin-bottom: 18px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid v-bind('theme.dividerColor');
}

.head {
  margin-bottom: 10px;
  font-size: 15px;
  font-weight: 600;
}

.head.sub {
  margin-top: 18px;
}

.chart {
  height: 220px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 18px;
  align-items: start;
}

.row {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr) 64px 72px;
  gap: 10px;
  align-items: center;
  min-height: 32px;
  font-size: 14px;
}

.row.labels {
  min-height: 22px;
  font-size: 12px;
}

.name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row:has(.name.wide) {
  grid-template-columns: 176px minmax(0, 1fr) 56px 72px;
}

.rate {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rate .num {
  width: 36px;
}

.track {
  display: block;
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: v-bind('theme.actionColor');
  overflow: hidden;
}

.track > span {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: v-bind('theme.primaryColor');
}

.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.empty {
  margin: 4px 0 0;
  font-size: 14px;
}

.outfits {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  gap: 12px;
}

.outfit {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: 13px;
}

.outfit img {
  width: 80px;
  height: 80px;
  object-fit: contain;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

th {
  padding: 0 0 6px;
  font-size: 12px;
  font-weight: normal;
  text-align: left;
}

th.num {
  text-align: right;
}

td {
  height: 36px;
  padding: 0;
  border-top: 1px solid v-bind('theme.dividerColor');
}

th + th,
td + td {
  padding-left: 10px;
}

.nowrap {
  white-space: nowrap;
}

.who {
  max-width: 160px;
}

.link {
  display: inline-flex;
  max-width: 100%;
  color: inherit;
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
}

.placeholder {
  height: 320px;
}

@media (max-width: 1100px) {
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 768px) {
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .row,
  .row:has(.name.wide) {
    grid-template-columns: 96px minmax(0, 1fr) 52px 64px;
    gap: 8px;
    font-size: 13px;
  }

  .card {
    padding: 12px;
  }

  table {
    font-size: 13px;
  }
}
</style>
