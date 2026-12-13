const files=["index.html","app.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","pdf-lib.min.js"], version="7d460567c20992ffefcc46c9336a565ad84ebc739617ca118f80f29b5dae9430"
const prefix=self.registration.scope+'book-'
const name=prefix+version
self.oninstall=e=>e.waitUntil(caches.open(name).then(cache=>cache.addAll(files)))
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
