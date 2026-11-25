// 判题狗的 service worker：只做一件事 —— 断网时打开页面，给一张中文的「网络断了」，
// 而不是浏览器的恐龙页。
//
// **刻意不缓存任何构建产物和接口。** 判题、提交、课堂任务全都要连服务器，离线缓存帮不上忙；
// 反过来一旦缓存了 index.html，push 部署之后学生会继续拿到旧版本（这正是 Caddyfile 给
// index.html 设 no-cache 想避免的）。带 hash 的 /assets/* 已经由 HTTP 缓存永久命中，不用这里管。
//
// 改这个文件后浏览器会自己发现（sw.js 走 Caddy 的 no-cache，注册时也绕过 HTTP 缓存），
// 新版本装好就接管，不用学生关标签页。改了 offline.html 就把 CACHE 的版本号加一
// （它是自包含的：狗头是内嵌的 SVG —— 断网时 SW 不接图片请求，外链的图会裂）。

const CACHE = 'oj-offline-v1'
const OFFLINE_URL = '/offline.html'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      // 导航预加载：SW 启动和页面请求并行，不让 SW 拖慢打开页面
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable()
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  // 只接页面导航；图片、脚本、接口、WebSocket 一概不碰，照常走网络和 HTTP 缓存
  if (event.request.mode !== 'navigate') return
  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse
        if (preloaded) return preloaded
        return await fetch(event.request)
      } catch {
        return (await caches.match(OFFLINE_URL)) || Response.error()
      }
    })(),
  )
})
