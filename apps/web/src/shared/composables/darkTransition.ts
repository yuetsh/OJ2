import { useColorScheme, type ColorScheme } from 'shared/composables/dark'

/**
 * 圆环从哪儿开始扩散。正常点击就用指针落点；键盘触发（Enter / 空格）时浏览器给的
 * clientX/clientY 是 0，照用会让圆环从屏幕左上角冒出来——那种情况退回按钮自己的中心。
 * `event.detail` 是点击次数，键盘触发时为 0，用它区分最省事。
 */
function revealOrigin(event: MouseEvent) {
  if (event.detail > 0) return { x: event.clientX, y: event.clientY }
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

/**
 * 明暗切换 + 圆环扩散过渡。
 *
 * 从 Header 里搬出来的：这套动画细节和「顶栏该放什么」没有关系，
 * 哪个页面想再放一个主题开关都能直接用。
 *
 * `setScheme` 选浅色 / 深色 / 跟随系统；页面看起来不变的（系统本来就是暗色、从「深色」换成
 * 「跟随系统」）只记下选择，不放动画。圆环从哪儿扩散：给了点击事件就从落点，给了元素就从它的中心
 * （下拉菜单里选的，点击事件落在菜单项上，菜单一关就没了），都没给从屏幕中间
 */
export function useDarkTransition() {
  const { scheme, systemDark, isDark } = useColorScheme()

  function setScheme(next: ColorScheme, from?: MouseEvent | HTMLElement | null) {
    const dark = next === 'auto' ? systemDark.value : next === 'dark'
    if (dark === isDark.value || !document.startViewTransition) {
      // View Transitions 要 Chrome 111，机房那批 105 没有，直接切、不做动画。
      scheme.value = next
      return
    }
    const { x, y } = originOf(from)
    // 半径要取到**最远**那个角的距离。用 hypot(x, y) 只覆盖到左上角，
    // 点在偏左上时右下角会有一块旧画面等圆环扩过去，看着像是没刷新。
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
    document
      .startViewTransition(() => {
        scheme.value = next
      })
      .ready.then(() => {
        document.documentElement.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`],
          },
          {
            duration: 400,
            easing: 'ease-in-out',
            pseudoElement: '::view-transition-new(root)',
          },
        )
      })
      .catch(() => {})
  }

  function toggleDark(event: MouseEvent) {
    setScheme(isDark.value ? 'light' : 'dark', event)
  }

  return { scheme, isDark, setScheme, toggleDark }
}

function originOf(from?: MouseEvent | HTMLElement | null) {
  if (from instanceof MouseEvent) return revealOrigin(from)
  if (from) {
    const rect = from.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 }
}

/** 三种外观，菜单和按钮共用一份：顺序、叫法、图标都在这里 */
export const SCHEME_OPTIONS: readonly { key: ColorScheme; label: string; icon: string }[] = [
  { key: 'light', label: '浅色', icon: 'ph:sun' },
  { key: 'dark', label: '深色', icon: 'ph:moon' },
  { key: 'auto', label: '跟随系统', icon: 'ph:desktop' },
]
