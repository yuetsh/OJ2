/**
 * 加载 lightningcss（课件上传时把 CSS 降级到 Chrome 105，见 services/courseware.ts）。
 *
 * 它和 jieba 一样是 `.node` 原生模块，坑也一样，两种形态各走各的路 —— 来龙去脉见
 * `src/vendor/jieba.ts` 顶部的注释，这里不重复：
 *
 * - 开发形态：用包自己的入口（`lightningcss` 的 index.js 按平台 `require` 子包）；
 * - 编译形态：把 `.node` 用 `with { type: "file" }` 内嵌，运行时从 `/$bunfs/root/` 下 `require`。
 *
 * 包的入口除了按平台 require 子包，只多挂了 browserslistToTargets / composeVisitors 这几个
 * 纯 JS 的帮手，我们都不用，所以编译形态下直接拿原生模块的 transform 是同一个东西（访问器也是
 * 原生模块自己认的，2026-12-20 实测过）。
 *
 * 平台写死 linux-x64-gnu，换基底镜像或 CPU 架构时要和 apps/api/package.json 里
 * `lightningcss-linux-x64-gnu` 那条依赖一起改（为什么要显式写那条依赖，同见 jieba.ts）。
 */

import type { CustomAtRules, TransformAttributeOptions, TransformAttributeResult, TransformOptions, TransformResult } from 'lightningcss'

import { isCompiled } from '../runtime'

export interface LightningCss {
  transform(options: TransformOptions<CustomAtRules>): TransformResult
  transformStyleAttribute(options: TransformAttributeOptions): TransformAttributeResult
}

let loading: Promise<LightningCss> | null = null

export function lightningCss(): Promise<LightningCss> {
  loading ??= load()
  return loading
}

async function load(): Promise<LightningCss> {
  if (!isCompiled) return (await import('lightningcss')) as unknown as LightningCss

  const addonPath = (
    await import('lightningcss-linux-x64-gnu/lightningcss.linux-x64-gnu.node', {
      with: { type: 'file' },
    })
  ).default as unknown as string
  try {
    return require(addonPath) as LightningCss
  } catch (error) {
    throw new Error(
      `加载 lightningcss 原生模块失败（${addonPath}）。若已更换容器基底或 CPU 架构，` +
        `需同步修改 src/vendor/lightningcss.ts 里写死的 linux-x64-gnu 导入。原始错误：${String(error)}`,
    )
  }
}
