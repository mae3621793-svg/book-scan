const files=["index.html","app.js","camera.js","scan.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","NOTICE.txt","jpn.traineddata","jpn_vert.traineddata","ocr-core.js","ocr-worker.js","pdf-reader.js","pdf-worker.js","tesseract.min.js","pdf-lib.min.js"], version="24e5476353f2e1339cd7f5b4de13e6be31dbb64bc13a3a09b834f195781d9631"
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

