/**
 * 课件放映的两件事：在文档开头插存储替身，判断当前浏览器够不够新。
 * 设计见 docs/specs/2026-12-18-courseware-design.md 第 5、6 节，做法都在原型里实测过。
 */

/**
 * 课件跑在不带 allow-same-origin 的 sandbox iframe 里，是个不透明的源：localStorage / sessionStorage 一访问就抛
 * SecurityError，「存一下进度」这种常见写法会让整页停住。所以在文档开头插这一小段，把两者换成内存版：能存能取，
 * 关掉就没了。只在原来的访问会抛异常时才换；用 Proxy 包一层，`localStorage.foo = 'x'` 这种按属性读写也能用。
 * 写成 ES5（课件可能跑在 Chrome 105 上，这段不经过构建）。
 */
const STORAGE_SHIM =
  '<script>(function(){' +
  'function mem(){var d=new Map();var api={getItem:function(k){k=String(k);return d.has(k)?d.get(k):null},' +
  'setItem:function(k,v){d.set(String(k),String(v))},removeItem:function(k){d.delete(String(k))},clear:function(){d.clear()},' +
  'key:function(i){var keys=Array.from(d.keys());return keys[i]===undefined?null:keys[i]}};' +
  'return new Proxy(api,{get:function(t,p){if(p==="length")return d.size;if(p in t||typeof p!=="string")return t[p];return d.has(p)?d.get(p):undefined},' +
  'set:function(t,p,v){d.set(String(p),String(v));return true},has:function(t,p){return p in t||d.has(p)},deleteProperty:function(t,p){d.delete(String(p));return true},' +
  'ownKeys:function(){return Array.from(d.keys())},getOwnPropertyDescriptor:function(t,p){if(d.has(p))return{value:d.get(p),enumerable:true,configurable:true,writable:true}}})}' +
  'var names=["localStorage","sessionStorage"];for(var i=0;i<names.length;i++){var n=names[i];' +
  'try{window[n].length}catch(e){try{Object.defineProperty(window,n,{value:mem(),configurable:true,enumerable:true})}catch(e2){}}}' +
  '})()</script>'

/**
 * 替身插在 `<!DOCTYPE …>` 之后（放在它前面会让页面掉进怪异模式），按**字节**偏移切，不把几十 MB 的文件变成字符串。
 * 解码文件头必须保留 BOM：`blob.text()` 会把 BOM 吃掉，偏移少 3 个字节，脚本插进 `<!doctype>` 中间，页面直接坏掉（实测踩过）。
 * 前面允许有 BOM、空白、注释；没有 DOCTYPE 就插在最前面（那种页面本来就是怪异模式）。
 * UTF-8 的文件按 UTF-8 解码再算回字节数（注释里可能有中文）；别的编码按 latin1 解码，一个字节一个字符，长度就是字节数。
 */
async function shimOffset(blob: Blob, encoding: string) {
  const bytes = new Uint8Array(await blob.slice(0, 4096).arrayBuffer())
  const utf8 = encoding === 'utf-8'
  const head = new TextDecoder(utf8 ? 'utf-8' : 'latin1', { ignoreBOM: true }).decode(bytes)
  const match = /^\uFEFF?\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(head)
  if (!match) return 0
  return utf8 ? new TextEncoder().encode(match[0]).length : match[0].length
}

/** 拼出给 iframe 的 Blob：原文件 + 替身。编码不写死 UTF-8（网上找来的中文网页可能是 GBK），用上传时判定的那个 */
export async function stageBlob(file: Blob, encoding: string) {
  const offset = await shimOffset(file, encoding)
  return new Blob([file.slice(0, offset), STORAGE_SHIM, file.slice(offset)], { type: `text/html;charset=${encoding}` })
}

/** iframe 的沙箱：不给 allow-same-origin（读不到 OJ 的 token、调不了接口），不给 allow-top-navigation（不能把 OJ 跳走） */
export const STAGE_SANDBOX = 'allow-scripts allow-modals allow-forms allow-popups'

/** 浏览器的 Chrome 大版本（Edge、国产浏览器的标识里也带 Chrome/xx）；读不出来是 null，比如 Firefox */
export function chromeVersion(): number | null {
  const match = /Chrome\/(\d+)/.exec(navigator.userAgent)
  return match ? Number(match[1]) : null
}

/** 这台电脑的浏览器比课件要求的旧：放映页提醒一句（设计第 6 节）。读不出 Chrome 版本的不提醒 */
export function browserTooOld(minChrome: number | null) {
  const version = chromeVersion()
  return minChrome !== null && version !== null && version < minChrome
}
