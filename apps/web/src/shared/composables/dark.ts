import { createGlobalState, useColorMode } from '@vueuse/core'
import { computed } from 'vue'

/** 浅色 / 深色 / 跟随系统。存在 localStorage 的 `vueuse-color-scheme`（VueUse 的默认键，原来 useDark 就存这里） */
export type ColorScheme = 'light' | 'dark' | 'auto'

const SCHEMES: readonly ColorScheme[] = ['light', 'dark', 'auto']

/**
 * 全站只有一份明暗状态。**别再从 `@vueuse/core` 直接取 useDark / useColorMode** ——
 * auto-import 已经把 `useDark` 指到这里（apps/web/vite.config.ts 的 priority）。
 *
 * VueUse 的 useColorMode 每个实例挂载时都要把 `<html>` 的 class 「同步」一遍，同步的写法是
 * 往 `<head>` 插一段关掉过渡的 `<style>`、`getComputedStyle()` 逼浏览器当场重算整页样式、
 * 再删掉。亮色模式下它那句「没什么要改就跳过」永远不成立（要摘的 `dark` 本来就不在，它也算
 * 一次改动），所以**每个实例挂载一次就是一次整页样式重算**。
 *
 * 提交列表每行的结果胶囊（StatusPill → useTone）都调 useDark：一页 30 行就是 30 次，翻页、
 * 切筛选再来 30 次，右栏换一条又是三四次。2026-11 实测（生产构建、CPU 降速 6 倍）首屏
 * 光这一处就占了 1.3 秒。全站共用一个之后只在第一次挂载时同步，后面的调用都是读同一个 ref。
 *
 * 「跟随系统」一直都有：没选过的人存的就是 auto，原来 useDark 切到和系统一样的那一边时
 * 也会悄悄存回 auto —— 只是界面上只有一个开关，看不出来也选不了。现在三种明着给。
 */
export const useColorScheme = createGlobalState(() => {
  const mode = useColorMode({
    modes: { dark: 'dark', light: '' },
    // 剩下的那一次（一进页面它还要同步两遍）也省掉：<html> 上的 class 已经对了就不动。
    // 只有真要切换时才走它原来那套（关过渡 + 重算），切暗色不会有颜色慢慢渐变的过渡。
    // 这里拿到的是算好的明暗（auto 已经按系统换成了 light / dark）
    onChanged(state, defaultHandler) {
      if (document.documentElement.classList.contains('dark') === (state === 'dark')) return
      defaultHandler(state)
    },
  })

  /** 选的是哪一种。库里要是存了别的值（手改过 localStorage），当成跟随系统 */
  const scheme = computed<ColorScheme>({
    get: () => (SCHEMES.includes(mode.store.value as ColorScheme) ? (mode.store.value as ColorScheme) : 'auto'),
    set: (value) => {
      mode.store.value = value
    },
  })

  /** 系统现在是不是暗色（「跟随系统」时页面就是它） */
  const systemDark = computed(() => mode.system.value === 'dark')

  /** 页面现在是不是暗色。直接赋值等于明着选浅色或深色 */
  const isDark = computed<boolean>({
    get: () => mode.state.value === 'dark',
    set: (dark) => {
      scheme.value = dark ? 'dark' : 'light'
    },
  })

  return { scheme, systemDark, isDark }
})

export const useDark = () => useColorScheme().isDark
