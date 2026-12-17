// Optional on-device data. Nothing is fetched until the user chooses
// Download. Each JS, WASM, dictionary and model file is versioned and
// checked BEFORE being made available to the service worker.
const root=new URL('./voice-data/',import.meta.url).href
const cdn='https://cdn.jsdelivr.net/npm/kokoro-js-jp@0.2.0/dist/'
const repo='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/'
const wasm='https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/'
const files=[
 // Use the upstream package URL for installation. The runtime URL is
 // reserved for the service worker's offline dynamic import.
 ["ort-wasm-simd-threaded.jsep.mjs",'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/dist/',44484,'08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'],
 ["kokoro-jp.web.js",cdn,2141468,'a68ed6c4dd7ac5ff10003fbc804ac115ab23043ec14012b479b4241af404ea2d'],
 ["open_jtalk_dic_utf_8-1.11.tar.gz",cdn,23643819,'33e9cd251bc41aa2bd7ca36f57abbf61eae3543ca25ca892ae345e394cb10549'],
 ["openjtalk-voice.htsvoice",cdn,862503,'f3be49a6838904a6c218790b64e07c3e83c1886e995dca284b413caab19184de'],
 ["browser/worker.js",cdn,2824,'14066bd9c07ab094bad69f35b1aa46b0c2f824217ff4f77f6d04c62af5bab854'],
 ["openjtalk-wasm-wrapper-D6E3BSJO.js",cdn,93921,'c9d86db89c2c472c0149044d490469309e68e62452cb0e033b2e66d0adaa333a'],
 ["openjtalk-wasm.wasm",cdn,395024,'b7733926d488d28d3e80d9590e1d9fd286dc880e8c4b70505ca15bd10dcdca27'],
 ["ort-wasm-simd-threaded.jsep.wasm",wasm,21596019,'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39'],
 ["config.json",repo,44,'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f'],
 ["tokenizer_config.json",repo,113,'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20'],
 ["tokenizer.json",repo,3497,'77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34'],
 ["onnx/model_quantized.onnx",repo,92361116,'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478'],
 ["voices/jf_alpha.bin",repo,522240,'56b479360aad9f367aeb8cef908f9201cf48b4555e488c5f4590c9dfcd978bb6'],
 ["voices/jf_gongitsune.bin",repo,522240,'0f1181f3772d27b7c12aaf4bcd71e31b186c4146e330d074a3dc64ee392af396'],
 ["voices/jf_nezumi.bin",repo,522240,'13cb71eebb0b48739d444558322aa35a8c9a489b80e1e631f14d2e6aea93026b'],
 ["voices/jf_tebukuro.bin",repo,522240,'29c6c0561b4288d59639677bebe7533c919743d5ea68d0d2ae992644beea6696'],
 ["voices/jm_kumo.bin",repo,522240,'09e959d239724c734d65661f06f14cdabcddfd476bfaaad905a937099ae9e64f']
]
const ndl='https://raw.githubusercontent.com/ndl-lab/ndlocr-lite/339d8e458774f8f63b833135df16ccae500eb04a/src/'
const ort='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/'
const recognition=[
 ['NDLmoji.yaml',ndl+'config/',42434,'f6ad5a2de444b495155866af811cf1a98309dcae3225db802767ea531a2dc529'],
 ['parseq-ndl-24x384-50-tiny-278epoch-261124.onnx',ndl+'model/',37808553,'d3dd9e7733aeff5c9f50687c7da6e8d01915a0bf07cfbefe1d9ac58241c61471'],
 ['ort.wasm.min.mjs',ort,48259,'6ef726f355b791129f7ddf3f62e7877a16b9b777abe87004b8ab306e6b9cf265'],
 ['ort-wasm-simd-threaded.mjs',ort,20856,'30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8'],
 ['ort-wasm-simd-threaded.wasm',ort,11210254,'71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4']
]
const ocrRoot=new URL('./ocr-data/',import.meta.url).href
export const voiceCache=root+'ja-1'
export const packageSize=files.reduce((n,f)=>n+f[2],0)
// The light voice needs only the same verified dictionary, voice and
// Open JTalk runtime as the larger pack. Share their existing cache keys.
const lightFiles=files.filter(([path])=>/^open(?:_jtalk|jtalk-)/.test(path))
export const lightSize=lightFiles.reduce((n,f)=>n+f[2],0)
export const recognitionSize=recognition.reduce((n,f)=>n+f[2],0)
function pack(kind){
 if(kind==='light')return {root,files:lightFiles,name:voiceCache}
 return kind==='ocr'?{root:ocrRoot,files:recognition,name:ocrRoot+'ja-1'}:{root,files,name:voiceCache}
}
export async function hasPack(kind){
 const {root,files,name}=pack(kind)
 if(!globalThis.caches||!await caches.has(name))return false
 const cache=await caches.open(name)
 const paths=new Set((await cache.keys()).map(r=>r.url))
 return files.every(f=>paths.has(root+f[0]))
}
export async function deletePack(kind){return caches.delete(pack(kind).name)}
export async function installPack(progress,signal,kind){
 const {root,files,name}=pack(kind)
 // A first-time visitor can tap Download while the app shell is being
 // cached. Wait for the active worker so its offline asset URLs resolve.
 const service=navigator.serviceWorker
 if(service&&!service.controller&&!signal.aborted&&navigator.onLine){
   await new Promise(resolve=>{
     const finish=()=>{
       clearTimeout(timer)
       service.removeEventListener('controllerchange',finish)
       signal.removeEventListener('abort',finish)
       resolve()
     }
     const timer=setTimeout(finish,20000)
     service.addEventListener('controllerchange',finish)
     signal.addEventListener('abort',finish)
     if(service.controller)finish()
   })
 }
 if(signal.aborted)throw new DOMException('停止','AbortError')
 if(!navigator.serviceWorker?.controller||!window.caches||!globalThis.crypto?.subtle){
   throw Error('オフラインの準備が終わってから、画面を開き直してください。')
 }
 if(!navigator.onLine)throw Error('データの追加にはインターネット接続が必要です。')
 const cache=await caches.open(name)
 let total=0
 for(const [path,base,size,expected] of files){
   if(signal.aborted)throw new DOMException('停止','AbortError')
   const key=root+path
   const saved=await cache.match(key)
   if(saved?.headers.get('X-Content-Hash')===expected){total+=size;progress(total);continue}
   const response=await fetch(base+path,{credentials:'omit',referrerPolicy:'no-referrer',signal,cache:'no-store'})
   if(!response.ok)throw Error('データの取得に失敗しました。通信を確認してから再試行してください。')
   let bytes
   if(response.body){
     const reader=response.body.getReader()
     const all=new Uint8Array(size)
     let i=0
     for(;;){
       const {done,value}=await reader.read()
       if(done)break
       if(i+value.length>size){await reader.cancel();throw Error('データのサイズを確認できません。')}
       all.set(value,i);i+=value.length
       progress(total+i)
     }
     bytes=all.buffer
   }else bytes=await response.arrayBuffer()
   const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('')
   if(hash!==expected)throw Error('データの検証に失敗しました。再試行してください。')
   if(signal.aborted)throw new DOMException('停止','AbortError')
   const type=/\.m?js$/.test(path)?'text/javascript':path.endsWith('.wasm')?'application/wasm':
     path.endsWith('.json')?'application/json':'application/octet-stream'
   await cache.put(key,new Response(bytes,{headers:{'Content-Type':type,'X-Content-Hash':hash}}))
   total+=size;progress(total)
 }
 if(!await hasPack(kind))throw Error('データを保存できません。端末の空き容量をご確認ください。')
}
