// Dedicated worker. The library is given only pre-verified, cached
// assets. Its default Hub URLs are resolved locally, including offline.
const base=new URL('voice-data/',import.meta.url).href
const local=self.fetch.bind(self)
const hf='https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/'
const ort='https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/'
self.fetch=(request,options)=>{
 const url=new URL(typeof request==='string'?request:request.url||request.href,import.meta.url).href
 for(const prefix of [hf,ort,base]){
   if(url.startsWith(prefix)){
     const path=url.slice(prefix.length)
     if(!/^[\w./-]+$/.test(path)||path.includes('..'))break
     return local(base+path,{signal:options?.signal})
   }
 }
 throw Error('音声データの保存先を確認できません。')
}
// Skip the library's second, unversioned copy of the same ONNX model.
Object.defineProperty(self,'caches',{value:{open:async()=>({
 match:async()=>undefined,put:async()=>{}
})}})
let model
async function generate({text,voice,speed}){
 if(!model){
   const {KokoroJP}=await import('./voice-data/kokoro-jp.web.js')
   model=await KokoroJP.load({dtype:'q8',device:'wasm',japanese:{assetsUrl:base}})
 }
 const data=await model.speak(text,voice,speed)
 const rate=data.sampling_rate,pcm=data.audio
 if(!pcm?.length||!rate)throw Error('音声が空です。')
 let l=0,r=pcm.length
 while(l<r&&Math.abs(pcm[l])<.002)l++
 while(r>l&&Math.abs(pcm[r-1])<.002)r--
 if(r===l)throw Error('音声を作成できませんでした。')
 const samples=pcm.slice(Math.max(0,l-Math.round(.04*rate)),Math.min(pcm.length,r+Math.round(.13*rate)))
 return {samples,rate}
}
self.onmessage=async({data})=>{
 try{
   const {samples,rate}=await generate(data)
   self.postMessage({id:data.id,rate,samples},[samples.buffer])
 }catch(e){self.postMessage({id:data.id,error:String(e?.message||e)})}
}
