import type { Router } from 'vue-router'

/**
 * 列表页点进详情、再按返回：回到原来滚到的地方。
 *
 * vue-router 的 scrollBehavior 只管 window，而本站滚的从来不是 window —— 电脑上是页面自己的
 * 列表框（题目列表的 .rows），手机上是外层 n-layout 的容器。前者随页面卸载没了，后者被详情页
 * 换了内容，所以原来每次返回都在最顶上。这里在离开前把这些容器的 scrollTop 记在「这一条历史记录」
 * 名下，按返回 / 前进回到这一条时，等页面把数据拉回来再放回去。
 *
 * 只在浏览器的返回 / 前进（popstate）时恢复：从顶栏点「题库」进来是新的一次，该从头看。
 */

/** 键是 vue-router 记在 history.state 里的 position，一条历史记录一个；值连着地址存，防止错配 */
const saved = new Map<number, { path: string; tops: number[] }>()

/** 最近一次走完的导航停在哪一条历史记录上 */
let currentEntry: number | null = null
let popPending = false
/** 当前这次导航是不是浏览器的返回 / 前进 */
let arrivedByPop = false

function entryPosition(): number | null {
  const position = history.state?.position
  return typeof position === 'number' ? position : null
}

/** main.ts 里装一次 */
export function trackHistoryMoves(router: Router) {
  // listen 只在 popstate 时回调（push / replace 不走这里），而且是同步的，早于守卫
  router.options.history.listen(() => {
    popPending = true
  })
  router.beforeEach(() => {
    arrivedByPop = popPending
    popPending = false
  })
  // 离开守卫跑的时候，返回键已经把 history.state 换成了要去的那条，所以得在这里先记下来
  router.afterEach(() => {
    currentEntry = entryPosition()
  })
}

/** 往上找真正在滚的那层。n-layout-content 也带 .n-layout-scroll-container 类却不滚，按计算样式找 */
export function scrollParent(el: HTMLElement | null | undefined): HTMLElement | null {
  for (let node = el?.parentElement; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return node
  }
  return null
}

/**
 * 在页面 setup 里调。`scrollers` 每次调用都现找一遍（电脑和手机滚的不是同一层），顺序要固定。
 * 返回的函数在首屏数据渲染好之后调一次：是返回过来的就滚回原处，否则什么都不做。
 */
export function useScrollRestore(scrollers: () => (HTMLElement | null | undefined)[]) {
  const route = useRoute()
  const byPop = arrivedByPop
  const entry = entryPosition()
  let done = false

  onBeforeRouteLeave(() => {
    if (currentEntry === null) return
    saved.set(currentEntry, { path: route.fullPath, tops: scrollers().map((el) => el?.scrollTop ?? 0) })
  })

  return async function restore() {
    if (done) return
    done = true
    if (!byPop || entry === null) return
    const record = saved.get(entry)
    if (!record || record.path !== route.fullPath) return
    await nextTick()
    scrollers().forEach((el, i) => {
      if (el && record.tops[i]) el.scrollTop = record.tops[i]
    })
  }
}
