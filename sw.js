const files=["index.html","app.js","camera.js","scan.js","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png","NOTICE.txt","jpn.traineddata","jpn_vert.traineddata","ocr-core.js","ocr-worker.js","pdf-reader.js","pdf-worker.js","tesseract.min.js","pdf-lib.min.js","reader-180.png","reader-192.png","reader-512.png","reader-art.svg","reader-check.wav","reader-enhancement.js","reader-icon.svg","reader-layout.js","reader-lines.js","reader-notices.txt","reader-package.js","reader-pdf.js","reader-recognize.js","reader-settings.js","reader-store.js","reader-synth.js","reader-text.js","reader-voice.js","reader.css","reader.html","reader.js","reader.webmanifest"], version="1a1bf0d6a431afa0a5673a141836fbc1ee87afd9875cc1488b2f7d37af867760"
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
// Safari requests audio in byte ranges, even for a short local WAV.
async function audioRange(hit,range){
 const match=/^bytes=(\d+)-(\d*)$/i.exec(range)
 if(!match)return hit
 const data=await hit.arrayBuffer(),size=data.byteLength
 const start=+match[1],end=match[2]?Math.min(+match[2],size-1):size-1
 if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
 return new Response(data.slice(start,end+1),{status:206,headers:{
   'Content-Type':'audio/wav','Accept-Ranges':'bytes','Content-Length':String(end-start+1),
   'Content-Range':'bytes '+start+'-'+end+'/'+size
 }})
}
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
  // Let ONNX Runtime share a single model across CPU threads where the
  // browser supports it. Both app entry points, embedded reader and
  // dedicated workers must participate. Leave media/range responses,
  // file downloads and unrelated origins untouched.
  const respond=job=>e.respondWith(job.then(response=>{
    if(!response.ok||!['document','iframe','worker','sharedworker'].includes(e.request.destination))return response
    const headers=new Headers(response.headers)
    headers.set('Cross-Origin-Opener-Policy','same-origin')
    headers.set('Cross-Origin-Embedder-Policy','require-corp')
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers})
  }))
  const data=[voices,self.registration.scope+'ocr-data/'].find(p=>url.href.startsWith(p))
  if(data){
    respond(caches.open(data+'ja-1').then(cache=>cache.match(url.href))
      .then(response=>response||new Response('Optional data unavailable',{status:404})))
    return
  }
  if(url.href===self.registration.scope)url.pathname+='index.html'
  respond(caches.open(name).then(cache=>cache.match(url.href)).then(hit=>{
    if(!hit)return fetch(e.request)
    if(url.href===self.registration.scope+'reader-check.wav'&&e.request.headers.has('range'))
      return audioRange(hit,e.request.headers.get('range'))
    return hit
  }))
}
