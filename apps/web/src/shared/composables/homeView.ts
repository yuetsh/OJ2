import { STORAGE_KEY } from 'utils/constants'
import storage from 'utils/storage'
import { useUserStore } from 'shared/store/user'

/**
 * 首页显示哪一张：登录了是个人首页（学生 / 老师），没登录是题目列表。
 *
 * 首页、题目列表和备案页脚都要知道这件事：没登录时首页和 /problem 都出备案，
 * 电脑上并进题目列表的翻页那一行，布局底下那条就不再出。
 *
 * profile 回来之前先按上次的登录标记猜一个：干等的话 /profile 一失败首页就是
 * 白的，而先按「没登录」渲染又会让每个学生都先闪一下题目列表。
 */
export function useHomeShowsPersonal() {
  const userStore = useUserStore()
  return computed(() => (userStore.isFinished ? userStore.isAuthed : !!storage.get(STORAGE_KEY.AUTHED)))
}
