import { addAPIProvider } from '@iconify/vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'

import { STORAGE_KEY } from 'utils/constants'
import storage from 'utils/storage'

import App from './App.vue'
// 只为挂上 beforeinstallprompt 的监听：那个事件发得早，等顶栏挂上再听会错过
import 'shared/composables/installApp'
import { admins, ojs } from './routes'
import { trackHistoryMoves } from 'shared/composables/scrollRestore'

/**
 * iPhone 上点进字号小于 16px 的输入框（Naive 的输入框是 14px、代码编辑器 15px），
 * Safari 会自动把整页放大，而且退出输入也不缩回去，得学生自己双指缩。
 * maximum-scale=1 能关掉这个自动放大；iOS 10 起照样允许双指缩放，所以只给 iOS 加 ——
 * 安卓上这么写会真的禁掉双指放大，看题面图片、代码就没法放大了。
 */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
if (isIOS) {
  const viewport = document.querySelector('meta[name="viewport"]')
  viewport?.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1')
}

const router = createRouter({
  history: createWebHistory(),
  routes: [ojs, admins],
})
// 列表页按返回回到原来滚到的地方要分清「返回」和「新点进来」，见 scrollRestore.ts
trackHistoryMoves(router)

const pinia = createPinia()

// 创建 app 并安装插件
const app = createApp(App)
app.use(pinia)
app.use(router)

// 现在可以安全地使用 Store
import { useAuthModalStore } from './shared/store/authModal'
import { useUserStore } from './shared/store/user'

const authStore = useAuthModalStore()

// vue-router 5.4 起 next() 回调已弃用，改成返回值：返回 "/" 就是跳回首页，什么都不返回就是放行
router.beforeEach(async (to) => {
  // 检查是否需要认证
  if (to.matched.some((record) => record.meta.requiresAuth)) {
    if (!storage.get(STORAGE_KEY.AUTHED)) {
      authStore.openLoginModal()
      return '/'
    }
  }

  // 检查权限
  if (to.matched.some((record) => record.meta.requiresSuperAdmin || record.meta.requiresTeacherAdmin || record.meta.requiresProblemPermission)) {
    if (!storage.get(STORAGE_KEY.AUTHED)) {
      authStore.openLoginModal()
      return '/'
    }

    const userStore = useUserStore()
    if (!userStore.user) {
      try {
        await userStore.getMyProfile()
      } catch {
        return '/'
      }
    }
    if (to.matched.some((record) => record.meta.requiresSuperAdmin)) {
      if (!userStore.isSuperAdmin) {
        return '/'
      }
    } else if (to.matched.some((record) => record.meta.requiresTeacherAdmin)) {
      if (!userStore.isTeacherOrAbove) {
        return '/'
      }
    } else if (to.matched.some((record) => record.meta.requiresProblemPermission)) {
      if (!userStore.hasProblemPermission) {
        return '/'
      }
    }
  }
})

app.mount('#app')

// 线上写的是 `/iconify`（同源路径，由 Caddy 转给本站的 oj-iconify）：机房学生机只在学校内网、
// 出不了外网，写死 icon.xuyue.cc 这类外网地址图标就全白。同一份产物两个站点都用，所以不能写死主机，
// 按当前页面的 origin 补全成绝对地址 —— Iconify 拼请求时是 `resource + /noto.json?...`，要的是完整 URL
if (import.meta.env.PUBLIC_ICONIFY_URL) {
  addAPIProvider('', {
    resources: [new URL(import.meta.env.PUBLIC_ICONIFY_URL, location.origin).href.replace(/\/$/, '')],
  })
}

// PWA：让手机能「添加到主屏幕」、断网时给一张中文提示页。sw.js 不缓存构建产物，见那个文件的注释。
// 只在 https 下有 serviceWorker（机房内网是 http，这里直接跳过）；dev 下不注册，免得和 Vite 热更新打架。
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
