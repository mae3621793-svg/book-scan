const files=["index.html","app.js","camera.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","pdf-lib.min.js"], version="f4e987f1e132bd625616375d087848d39e33e2ce09e3f39dde81988a0b696726"
const prefix=self.registration.scope+'book-'
const name=prefix+version
self.oninstall=e=>e.waitUntil((async()=>{
  const cache=await caches.open(name)
  await cache.addAll(files.map(path=>new Request(new URL(path,self.registration.scope),{cache:"reload"})))
  await self.skipWaiting()
})())
self.onactivate=e=>e.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==name)await caches.delete(key)
  await self.clients.claim()
})())
self.onfetch=e=>{
  const url=new URL(e.request.url)
  url.search=''
  if(url.href===self.registration.scope)url.pathname+='index.html'
  e.respondWith(caches.open(name).then(cache=>cache.match(url.href)).then(hit=>hit||fetch(e.request)))
}

