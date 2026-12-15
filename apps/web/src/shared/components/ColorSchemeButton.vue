<script setup lang="ts">
import { Icon } from '@iconify/vue'
import type { DropdownOption } from 'naive-ui'
import type { ColorScheme } from 'shared/composables/dark'
import { SCHEME_OPTIONS, useDarkTransition } from 'shared/composables/darkTransition'

/**
 * 外观按钮：一个圆图标，点开选浅色 / 深色 / 跟随系统。用在没有个人菜单的地方
 * （没登录时的顶栏、后台顶栏）；登录后前台的在个人菜单里（Header 的 renderThemeRow）。
 * 图标跟着选的那一种走，跟随系统是显示器。
 */
withDefaults(defineProps<{ size?: 'small' | 'medium' }>(), { size: 'medium' })

const { scheme, setScheme } = useDarkTransition()
const button = useTemplateRef<{ $el: HTMLElement }>('button')

const current = computed(() => SCHEME_OPTIONS.find((it) => it.key === scheme.value) ?? SCHEME_OPTIONS[2]!)

const options = computed<DropdownOption[]>(() =>
  SCHEME_OPTIONS.map((option) => ({
    key: option.key,
    // 下拉菜单没有 extra 那一格（那是 n-menu 的），勾画在名字后面
    label: () =>
      h('span', { class: 'scheme-option' }, [
        option.label,
        scheme.value === option.key ? h(Icon, { icon: 'ph:check-bold', width: 14, class: 'scheme-check' }) : null,
      ]),
    icon: () => h(Icon, { icon: option.icon, width: 18 }),
  })),
)

// 菜单项一点就关了，圆环从按钮中间扩出去
const pick = (key: string) => setScheme(key as ColorScheme, button.value?.$el)
</script>

<template>
  <n-dropdown trigger="click" :options="options" @select="pick">
    <n-button ref="button" quaternary circle :size="size" :title="`外观：${current.label}`" :aria-label="`外观：${current.label}`">
      <template #icon>
        <Icon :icon="current.icon" />
      </template>
    </n-button>
  </n-dropdown>
</template>

<style>
.scheme-option {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.scheme-check {
  color: var(--oj-link);
}
</style>
