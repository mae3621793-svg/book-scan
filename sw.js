const files=["index.html","app.js","camera.js","scan.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","NOTICE.txt","jpn.traineddata","jpn_vert.traineddata","ocr-core.js","ocr-worker.js","pdf-reader.js","pdf-worker.js","tesseract.min.js","pdf-lib.min.js","reader-180.png","reader-192.png","reader-512.png","reader-art.svg","reader-enhancement.js","reader-icon.svg","reader-layout.js","reader-lines.js","reader-notices.txt","reader-package.js","reader-pdf.js","reader-recognize.js","reader-settings.js","reader-store.js","reader-synth.js","reader-text.js","reader-voice.js","reader.css","reader.html","reader.js","reader.webmanifest"], version="76f5f9a2291f5d2f8ee0fea852a28bf5bc6ed1fe01232360b50408fe87ed9732"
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
  const voices=self.registration.scope+'voice-data/'
  if(e.request.method!=='GET')return
  // This runtime performs a dynamic import using its canonical URL.
  // Always serve the verified local copy when the voice pack is used.
  if(url.href==='https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.mjs')
    url.href=voices+'ort-wasm-simd-threaded.jsep.mjs'
  if(!url.href.startsWith(self.registration.scope))return
  url.search=''
  const data=[voices,self.registration.scope+'ocr-data/'].find(p=>url.href.startsWith(p))
  if(data){
    e.respondWith(caches.open(data+'ja-1').then(cache=>cache.match(url.href))
      .then(response=>response||new Response('Optional data unavailable',{status:404})))
    return
  }
  if(url.href===self.registration.scope)url.pathname+='index.html'
  e.respondWith(caches.open(name).then(cache=>cache.match(url.href)).then(hit=>hit||fetch(e.request)))
}
