<script setup lang="ts">
import { displayName } from '@oj2/contract'
import { Icon } from '@iconify/vue'
import { useThemeVars } from 'naive-ui'
import { RouterLink } from 'vue-router'
import { useBreakpoints } from 'shared/composables/breakpoints'
import { SCHEME_OPTIONS, useDarkTransition } from 'shared/composables/darkTransition'
import ColorSchemeButton from './ColorSchemeButton.vue'
import { useInstallApp } from 'shared/composables/installApp'
import { useAuthModalStore } from 'shared/store/authModal'
import { useCollabStore } from 'shared/store/collab'
import { useConfigStore } from '../store/config'
import { useUserStore } from '../store/user'
import HelpButton from './HelpButton.vue'
import ProblemJumpBox from './ProblemJumpBox.vue'

const userStore = useUserStore()
const configStore = useConfigStore()
const collabStore = useCollabStore()
const authStore = useAuthModalStore()
const route = useRoute()
const router = useRouter()

const { isMobile, isDesktop } = useBreakpoints()
const { isDark, scheme, setScheme } = useDarkTransition()
const theme = useThemeVars()
const dialog = useDialog()
const { way: installWay, install } = useInstallApp()

/**
 * 「装到桌面」：能直接弹系统安装框的就弹；iPhone 和微信 / QQ 里弹不了，告诉一句怎么装。
 * 浏览器判断不出能不能装的（国产手机自带浏览器），这一项就不出现，见 installApp.ts。
 */
function handleInstall() {
  if (installWay.value === 'prompt') {
    install()
    return
  }
  dialog.info({
    title: '装到桌面',
    showIcon: false,
    content:
      installWay.value === 'ios' ? '点浏览器的分享按钮，再选「添加到主屏幕」。' : '微信、QQ 里装不了。点右上角的 ⋯，选「在浏览器打开」，再从浏览器里装。',
    positiveText: '知道了',
  })
}

/**
 * 1280 以下（老师的笔记本）收一收：题号框变窄、「课堂任务」只留图标。
 * 机房的两种屏是 1280 和 1366，都走完整那版 —— 老师也会用机房的电脑。
 */
const compact = useMediaQuery('(max-width: 1279px)')
// 再窄（769–1023，很少见）一行放不下老师那版，允许折行，只保证不坏
const narrow = useMediaQuery('(max-width: 1023px)')

const tone = computed(() => ({
  activeBg: isDark.value ? 'rgba(99, 226, 183, 0.14)' : '#e7f5ed',
  activeText: isDark.value ? theme.value.primaryColor : theme.value.primaryColorPressed,
}))

/**
 * 站名后面的小标签：环境名、演示中。
 *
 * 演示模式除了下拉里那行「退出演示」再没有别的痕迹，而它是存在 localStorage 里
 * 的，刷新、关标签页都还在，只有退出登录才清 —— 不在这儿常驻标一下，很容易
 * 投屏完忘了退，第二天纳闷后台入口怎么没了。
 */
const envVersion = computed(() => {
  if (import.meta.env.PUBLIC_ENV === 'test') {
    return '测试版'
  } else if (import.meta.env.PUBLIC_ENV === 'dev') {
    return '开发版'
  }
  return ''
})

// 一级路径就是菜单 key，对不上的页面（/user、/achievement 等）
// 自然没有一项亮着。根路径没登录时就是题目列表（亮「题目」），登录了是个人首页（亮「首页」）
const active = computed(() => route.path.split('/')[1] || (userStore.isAuthed ? 'home' : 'problem'))

async function handleLogout() {
  await userStore.signOut()
  // 整页跳转而不是 router.replace：AI 分析、学情小结这些 store 还装着这个人的数据，
  // 机房下一个学生坐下来就能看到。重载一次把内存清干净，比挨个 reset 可靠。
  window.location.replace('/')
}

function handleToggleDemoMode() {
  const entering = !userStore.demoMode
  userStore.toggleDemoMode()
  // 进入演示模式时若正停在后台页面，当前界面已经失去权限，必须主动退出去
  if (entering && route.path.startsWith('/admin')) {
    router.push('/')
  }
}

function renderIcon(icon: string) {
  return () => h(Icon, { icon, width: 18 })
}

/**
 * 顶栏导航的唯一一张表：桌面端渲染成一排纯文字，窄屏收进「菜单」下拉。
 * `key` 就是一级路径，用来判定高亮（见上面的 active）。
 *
 * 顺序是 首页 / 自学 / 题目 / 提交 / 专题 / 比赛 / 排名 / 公告 / 实验室（下拉，见 labLinks）。「首页」只给登录了的：没登录时根路径
 * 就是题目列表，和「题目」是同一页（2026-11-03 用户要的，原来只能点左上角的站名回首页）。「自学」进自学首页（/learn），
 * 两门课、接着学哪一课都在那儿挑，不再是下拉。提交留在一级：学生天天回来看自己交的结果，老师课上翻全班代码也走它。
 * 公告 2026-10-13 回到顶栏（用户要的）：首页只放置顶那条了，别的公告得有个地方点得到。
 * 不用 n-menu：它横排每项固定占 100px，1280 宽的机房屏上会把顶栏挤成两行。
 */
interface NavLink {
  key: string
  label: string
  to: string
  show?: boolean
}

const navLinks = computed<NavLink[]>(() =>
  [
    { key: 'home', label: '首页', to: '/', show: userStore.isAuthed },
    { key: 'learn', label: '自学', to: '/learn' },
    { key: 'problem', label: '题目', to: '/problem' },
    { key: 'submission', label: '提交', to: '/submission', show: userStore.showSubmissions },
    { key: 'problemset', label: '专题', to: '/problemset' },
    { key: 'contest', label: '比赛', to: '/contest' },
    { key: 'rank', label: '排名', to: '/rank' },
    { key: 'announcement', label: '公告', to: '/announcement' },
  ].filter((link) => link.show !== false),
)

/**
 * 排在最后的「实验室」：点开是下拉，放不是天天做题的新玩法（2026-11-12 用户要的）。
 * 按门槛从低到高排：数据标注（不用写代码）→ 训练模型（不写代码，但要看懂准确率）→ 数据分析（写 pandas），
 * 也正好是数据处理流程里的先后。
 * key 同样是一级路径，下拉里任一项是当前页时「实验室」亮着。
 */
const labLinks: NavLink[] = [
  { key: 'labeling', label: '数据标注', to: '/labeling' },
  { key: 'model-training', label: '训练模型', to: '/model-training' },
  { key: 'data-analysis', label: '数据分析', to: '/data-analysis' },
]
const labMenu: DropdownOption[] = labLinks.map((link) => ({ label: link.label, key: link.key }))
const labActive = computed(() => labLinks.some((link) => link.key === active.value))

const mobileMenus = computed<DropdownOption[]>(() => [
  ...navLinks.value.map((link) => ({ label: link.label, key: link.key })),
  { type: 'group', label: '实验室', key: 'lab-group', children: labMenu },
  // 登录了的在个人菜单里装；没登录的手机上就只有这个菜单
  ...(installWay.value && !userStore.isAuthed
    ? [
        { type: 'divider', key: 'install-divider' },
        { label: '装到桌面', key: 'install' },
      ]
    : []),
])

function handleNavSelect(key: string) {
  if (key === 'install') {
    handleInstall()
    return
  }
  const link = [...navLinks.value, ...labLinks].find((item) => item.key === key)
  if (link) router.push(link.to)
}

const adminPath = computed(() => (userStore.isSuperAdmin ? '/admin' : '/admin/problem/list'))

/**
 * 外观放进个人菜单：顶栏右边留给老师的课堂工具。一行「外观」，右边写着当前选的是哪种；
 * 下面三块只放图标（浅色 / 深色 / 跟随系统），选中的那块浮起来（白底 + 主色），名字在悬停提示里。
 * 三块不带字是为了不撑宽菜单：带字时「跟随系统」那块把整个菜单撑到两倍宽，
 * 这一块的宽度只跟着菜单其他项走（样式里的 width: 0 + min-width: 100%）。
 * 点了菜单不关，切过去马上看得到效果，也看得到选中的是哪块。
 */
function renderThemeRow() {
  const current = SCHEME_OPTIONS.find((it) => it.key === scheme.value) ?? SCHEME_OPTIONS[2]!
  return h('div', { class: 'scheme-block' }, [
    h('div', { class: 'scheme-title' }, [h('span', null, '外观'), h('span', { class: 'scheme-current' }, current.label)]),
    h(
      'div',
      { class: 'scheme-tiles', role: 'radiogroup', 'aria-label': '外观' },
      SCHEME_OPTIONS.map((option) =>
        h(
          'button',
          {
            type: 'button',
            class: ['scheme-tile', { active: scheme.value === option.key }],
            role: 'radio',
            'aria-checked': scheme.value === option.key,
            'aria-label': option.label,
            title: option.label,
            onClick: (event: MouseEvent) => setScheme(option.key, event),
          },
          [h(Icon, { icon: option.icon, width: 18 })],
        ),
      ),
    ),
  ])
}

/**
 * 个人菜单只放「自己的东西」+ 后台入口 + 暗色开关。
 * 课堂求助、课堂任务挪到了顶栏上（HelpButton、下面的课堂任务链接），不在这里。
 */
const options = computed<Array<DropdownOption | DropdownDividerOption>>(() => {
  const work = userStore.isAdminRole || userStore.canToggleDemoMode
  return [
    {
      label: '进入后台',
      key: 'admin',
      show: userStore.isAdminRole,
      icon: renderIcon('ph:toolbox'),
      props: { onClick: () => router.push(adminPath.value) },
    },
    // 课件是老师上课用的工具，和后台入口放一组（设计 docs/specs/2026-12-18-courseware-design.md 第 6 节，暂定）
    {
      label: '上课课件',
      key: 'courseware',
      show: userStore.isTeacherOrAbove,
      icon: renderIcon('ph:presentation-chart'),
      props: { onClick: () => router.push({ name: 'coursewares' }) },
    },
    {
      label: userStore.demoMode ? '退出演示' : '进入演示',
      key: 'demo-mode',
      show: userStore.canToggleDemoMode,
      icon: renderIcon('ph:presentation'),
      props: { onClick: handleToggleDemoMode },
    },
    { type: 'divider', key: 'work-divider', show: work },
    {
      label: '我的主页',
      key: 'home',
      icon: renderIcon('ph:house'),
      props: { onClick: () => router.push('/user') },
    },
    {
      label: '我的成就',
      key: 'achievement',
      icon: renderIcon('ph:medal'),
      props: { onClick: () => router.push('/achievement') },
    },
    {
      label: '我的提交',
      key: 'status',
      icon: renderIcon('ph:list-checks'),
      props: { onClick: () => router.push('/submission?myself=1') },
    },
    {
      label: '智能分析',
      key: 'ai-analysis',
      icon: renderIcon('ph:sparkle'),
      props: { onClick: () => router.push('/ai-analysis') },
    },
    { type: 'divider', key: 'theme-divider' },
    {
      label: '装到桌面',
      key: 'install',
      show: installWay.value !== null,
      icon: renderIcon('ph:device-mobile'),
      props: { onClick: handleInstall },
    },
    { type: 'render', key: 'theme', render: renderThemeRow },
    { type: 'divider', key: 'logout-divider' },
    {
      label: '退出',
      key: 'logout',
      icon: renderIcon('ph:sign-out'),
      props: { onClick: handleLogout },
    },
  ]
})
</script>

<template>
  <header class="bar" :class="{ compact, wrap: isMobile || narrow }">
    <RouterLink to="/" class="brand">
      <Icon icon="streamline-emojis:dog" :height="26"></Icon>
      <span>{{ configStore.config?.websiteName }}</span>
      <n-tag v-if="envVersion" size="small" :bordered="false">{{ envVersion }}</n-tag>
      <n-tag v-if="userStore.demoMode" size="small" :bordered="false" type="warning"> 演示中 </n-tag>
    </RouterLink>
    <nav v-if="isDesktop" class="nav">
      <RouterLink v-for="link in navLinks" :key="link.key" :to="link.to" class="nav-link" :class="{ active: active === link.key }">
        {{ link.label }}
      </RouterLink>
      <n-dropdown trigger="click" :options="labMenu" size="large" @select="handleNavSelect">
        <button type="button" class="nav-link" :class="{ active: labActive }">
          实验室
          <Icon icon="ph:caret-down-bold" :width="11" />
        </button>
      </n-dropdown>
    </nav>
    <div class="spacer"></div>
    <div class="actions">
      <ProblemJumpBox v-if="isDesktop" :compact="compact" />
      <template v-if="isDesktop && collabStore.isTeacher">
        <!-- 和提交列表的「统计」同一种按钮：平时没底色，悬停出底色 -->
        <n-button
          quaternary
          class="tool-link"
          :type="active === 'task' ? 'primary' : 'default'"
          title="课堂任务"
          aria-label="课堂任务"
          @click="router.push('/task')"
        >
          <template #icon><Icon icon="ph:monitor" /></template>
          <template v-if="!compact">课堂任务</template>
        </n-button>
        <span class="divider"></span>
      </template>
      <n-dropdown v-if="isMobile" :options="mobileMenus" size="large" @select="handleNavSelect">
        <n-button>菜单</n-button>
      </n-dropdown>
      <template v-if="userStore.isFinished">
        <n-dropdown v-if="userStore.isAuthed" :options="options" size="large" placement="bottom-end">
          <n-button class="name" :title="userStore.user!.username">
            <span class="name-text">{{ displayName(userStore.user!.username) }}</span>
            <Icon icon="ph:caret-down-bold" :width="11" class="caret" />
          </n-button>
        </n-dropdown>
        <template v-else>
          <n-button secondary type="primary" @click="authStore.openLoginModal()"> 登录 </n-button>
          <n-button tertiary v-if="configStore.config?.allowRegister" @click="authStore.openSignupModal()"> 注册 </n-button>
          <!-- 没登录就没有个人菜单，外观只能留在顶栏 -->
          <ColorSchemeButton />
        </template>
      </template>
      <!-- 放在最末尾：出现、消失时左边的东西都不挪 -->
      <HelpButton />
    </div>
  </header>
</template>

<style scoped>
/* 加上 n-layout-header 的 1px 下边框正好 56，和题目页设计稿一致；
   题目页、教程页、流程图页的 calc(100vh - …) 都按 56 算的，改高度要一起改 */
.bar {
  height: 55px;
  box-sizing: border-box;
  padding: 0 20px;
  display: flex;
  align-items: center;
  gap: 28px;
  white-space: nowrap;
}

.bar.compact {
  gap: 20px;
}

/* 窄屏放不下一行：允许折行，高度跟着内容走 */
.bar.wrap {
  height: auto;
  min-height: 55px;
  padding: 8px 12px;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  font-size: 17px;
  font-weight: 700;
  color: v-bind('theme.textColor1');
  text-decoration: none;
}

.nav {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.nav-link {
  height: 32px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  gap: 3px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  font: inherit;
  cursor: pointer;
  color: v-bind('theme.textColor2');
  text-decoration: none;
}

.nav-link:hover {
  background: v-bind('theme.hoverColor');
}

/* 当前页：浅绿底块（设计稿「顶栏重设计 · 定稿」）。字色在暗色下换浅一档，
   深绿放在暗底上看不清 —— 和题目页课堂条同一个做法 */
.nav-link.active {
  background: v-bind('tone.activeBg');
  color: v-bind('tone.activeText');
  font-weight: 600;
}

.spacer {
  flex: 1 1 0;
}

.actions {
  display: flex;
  align-items: center;
  gap: 14px;
  flex: none;
}

/* 按钮左右自带的留白吃回去，和两边的间距不变 */
.tool-link {
  margin: 0 -8px;
}

.divider {
  width: 1px;
  height: 20px;
  background-color: v-bind('theme.dividerColor');
}

/* 学生用户名最长有 25 个字符：按钮最宽 160，多出来的省略，全名在 title 里 */
.name {
  max-width: 160px;
}

/* 1024 宽、老师那版、名字按最长的算，160 会挤进右边距 */
.bar.compact .name {
  max-width: 120px;
}

.name :deep(.n-button__content) {
  min-width: 0;
  gap: 4px;
}

.name-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.caret {
  flex: none;
}
</style>

<!-- 外观那一块是 render 出来挂在 dropdown 里的（teleport 到 body），scoped 够不着。
     字色、悬停底色要自己取 dropdown 的变量：teleport 出去就不在主题的容器里了，继承到的是
     body 的黑字，暗色下黑字压在深灰底上看不见 -->
<style>
/* 宽度只跟着菜单走，自己不往外撑：算菜单该多宽时它算 0，排版时再铺满（减去左右各 4px 外边距） */
.scheme-block {
  box-sizing: border-box;
  width: 0;
  min-width: calc(100% - 8px);
  margin: 2px 4px 4px;
  padding: 6px 8px 4px;
  color: var(--n-option-text-color);
}

.scheme-title {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13px;
  white-space: nowrap;
}

.scheme-title > :first-child {
  opacity: 0.6;
}

.scheme-current {
  color: var(--oj-link);
}

/* 三块放在一条浅灰的槽里，选中的那块浮起来 */
.scheme-tiles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  background-color: rgba(128, 128, 128, 0.12);
}

.scheme-tile {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  opacity: 0.75;
  transition:
    background-color 0.15s,
    opacity 0.15s;
}

.scheme-tile:hover {
  opacity: 1;
  background-color: rgba(128, 128, 128, 0.12);
}

.scheme-tile:focus-visible {
  outline: 2px solid var(--oj-link);
  outline-offset: 1px;
}

.scheme-tile.active {
  opacity: 1;
  color: var(--oj-link);
  background-color: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}

html.dark .scheme-tile.active {
  background-color: rgba(255, 255, 255, 0.14);
  box-shadow: none;
}
</style>
