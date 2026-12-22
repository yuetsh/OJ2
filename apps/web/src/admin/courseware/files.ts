import { COURSEWARE_MAX_BYTES } from '@oj2/contract'

/** 课件文件的几个小工具：目录编辑页（book.vue）和教材列表（books.vue）用 */

export function fileSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export const TOO_LARGE = `一个课件最大 ${COURSEWARE_MAX_BYTES / 1024 / 1024}MB`

/**
 * 网页自己的 `<title>`。换文件时后端不动标题，前端要知道新文件叫什么，才能问要不要跟着改。
 * 只读开头一段；按 UTF-8 读出乱码的按 GB18030 再读一遍（网上找来的中文网页可能是 GBK）。读不出来回空串。
 */
export async function readHtmlTitle(file: File) {
  const head = await file.slice(0, 256 * 1024).arrayBuffer()
  const find = (encoding: string) => /<title[^>]*>([^<]*)<\/title>/i.exec(new TextDecoder(encoding).decode(head))?.[1] ?? ''
  let title = find('utf-8')
  if (title.includes('\uFFFD')) title = find('gb18030')
  // 标题里的 &amp; 之类还原成字符
  const box = document.createElement('textarea')
  box.innerHTML = title
  return box.value.replace(/\s+/g, ' ').trim()
}

/** 不看空格算不算同一个标题：「初识Python语言」和「初识 Python 语言」是一回事 */
export function sameTitle(a: string, b: string) {
  return a.replace(/\s+/g, '') === b.replace(/\s+/g, '')
}
