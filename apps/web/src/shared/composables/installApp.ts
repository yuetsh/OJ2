/**
 * 「装到桌面」（PWA 安装）。三种情况：
 *
 * - 安卓 Chrome / Edge、电脑 Chrome：浏览器发 `beforeinstallprompt`，留着它，点菜单时直接弹系统的安装框。
 * - iPhone / iPad：Safari 从来不发这个事件，只能自己点「分享 → 添加到主屏幕」，点菜单时告诉一句怎么点。
 * - 微信 / QQ 里打开的：装不了，点菜单时让先换到浏览器里打开。
 *
 * 其余浏览器（华为、小米自带的那些）既不发事件、也没法判断能不能装，菜单项就不出现。
 * 已经是从桌面图标打开的（standalone），菜单项也不出现。
 *
 * `beforeinstallprompt` 在页面加载后很早就发，所以监听挂在模块顶层，由 main.ts 一开始就 import，
 * 不能等顶栏组件挂上再监听，会错过。
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const ua = navigator.userAgent
const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const inApp = /MicroMessenger|\bQQ\//i.test(ua)
const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

const deferred = shallowRef<BeforeInstallPromptEvent | null>(null)
const installed = ref(standalone)

window.addEventListener('beforeinstallprompt', (event) => {
  // 不让 Chrome 自己在底部弹「添加到主屏幕」的条，统一从菜单里装
  event.preventDefault()
  deferred.value = event as BeforeInstallPromptEvent
})
window.addEventListener('appinstalled', () => {
  installed.value = true
  deferred.value = null
})

export type InstallWay = 'prompt' | 'ios' | 'in-app'

export function useInstallApp() {
  const way = computed<InstallWay | null>(() => {
    if (installed.value) return null
    if (inApp) return 'in-app'
    if (deferred.value) return 'prompt'
    if (ios) return 'ios'
    return null
  })

  async function install() {
    const event = deferred.value
    if (!event) return
    // 一个事件只能 prompt 一次；没装的话浏览器过一阵会再发一个新的
    deferred.value = null
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === 'accepted') installed.value = true
  }

  return { way, install }
}
