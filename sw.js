const files=["index.html","app.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","pdf-lib.min.js"], version="163006d32f2d3eadf4c0c6ad34d4c2cba6a593a8e4b584d341c80ac8a4160116"
const prefix=self.registration.scope+'book-'
const name=prefix+version
self.oninstall=e=>e.waitUntil(caches.open(name).then(cache=>cache.addAll(files.map(path=>new Request(new URL(path,self.registration.scope),{cache:"reload"})))))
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

