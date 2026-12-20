<script setup lang="ts">
import { copyToClipboard } from 'utils/functions'

/**
 * 上传处附的「课件要求」和一段可以直接复制给 AI 的提示词（设计第 6 节）。来源不固定，与其事后检查出问题，
 * 不如做的时候就做对 —— 尤其 JS 的新接口上传时查不出来（设计 5.3），只能靠这里从源头避免。
 */
const message = useMessage()

const PROMPT = `请帮我写一个上课用的动态讲解网页，要求：
1. 只交一个 .html 文件，CSS、JS、图片全部内联在里面，不引用任何外网地址（不用 CDN、不用谷歌字体），也不引用别的文件。
2. 要在 Chrome 105 上正常运行。不要用这些写法：oklch() / lab() / color-mix() 等新颜色函数，dvh / svh / lvh 视口单位（用 vh），CSS 嵌套，subgrid；JS 不要用 ES2023 以后的新语法和新接口（例如 Object.groupBy、Array.prototype.toSorted、Set 的 union 等方法、正则的 v 标志）。
3. 在教室投影上看：字号要大（正文不小于 24px），对比度要高。
4. 交互要能一步一步点（「上一步 / 下一步」按钮），不要自动播放，不需要声音。
5. 不需要登录、不需要联网，打开就能用。

要讲的内容是：`

async function copy() {
  if (await copyToClipboard(PROMPT)) message.success('复制好了，粘给 AI 后在最后写上要讲的内容')
  else message.error('复制失败，手动选中复制吧')
}
</script>

<template>
  <n-collapse>
    <n-collapse-item title="课件要求（上传前看一眼）" name="requirements">
      <ul class="rules">
        <li><b>单个 .html 文件</b>，资源都内联在里面。zip 和文件夹暂时不收。</li>
        <li><b>不引用外网</b>：机房出不了外网，CDN 上的库、谷歌字体到了机房都加载不到。</li>
        <li><b>要在 Chrome 105 上能用</b>：机房有一部分电脑是 Chrome 105。新版 CSS 写法上传时会尽量自动降级，JS 的新语法和新接口降级不了。</li>
        <li><b>字号在投影上看得清</b>，交互要能一步一步点。</li>
        <li><b>不需要配音</b>：老师自己讲。OpenMAIC 导出时不勾配音，文件也小得多。</li>
        <li>最大 30MB（不带配音的 OpenMAIC 导出一般 10–20MB）。上传后会自动检查外链、缺文件和兼容问题，有问题也能传，只是提醒。</li>
      </ul>
      <div class="promptHead">
        <span>让 AI 写演示页时，把这段提示词复制过去：</span>
        <n-button size="small" @click="copy">复制提示词</n-button>
      </div>
      <pre class="prompt">{{ PROMPT }}</pre>
    </n-collapse-item>
  </n-collapse>
</template>

<style scoped>
.rules {
  margin: 0 0 12px;
  padding-left: 20px;
  line-height: 1.8;
}
.promptHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}
.prompt {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(128, 128, 128, 0.08);
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
}
</style>
