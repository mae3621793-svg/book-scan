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
let model,light
async function prepare(voice){
 if(voice==='ojt_mei'){
   if(light)return
   const {createOpenJTalkModule}=await import('./voice-data/openjtalk-wasm-wrapper-D6E3BSJO.js')
   const module=await createOpenJTalkModule({locateFile:path=>path.endsWith('.wasm')?base+'openjtalk-wasm.wasm':path})
   await module.configure('',base+'openjtalk-voice.htsvoice',base+'open_jtalk_dic_utf_8-1.11.tar.gz')
   light=module
 }else if(!model){
   const {KokoroJP}=await import('./voice-data/kokoro-jp.web.js')
   const next=await KokoroJP.load({dtype:'q8',device:'wasm',japanese:{assetsUrl:base}})
   await next.loadJapaneseG2POnce?.()
   model=next
 }
}
async function lightVoice(text,speed){
 // The WASM wrapper has a 20 s output buffer. Split unusually long
 // readings (including expanded dates and dictionary entries) on demand.
 function render(words){
   let data
   try{
     if(words.length<90)data=light.synthesize(words,JSON.stringify({speed}))
     if(data?.pcm.length&&data.pcm.length<19.95*data.sampleRate)return data
   }catch(error){if(words.length<12)throw error}
   if(words.length<2)throw Error('読みを合成できません。')
   const middle=Math.floor(words.length/2)
   let cut=middle,distance=middle
   for(const m of words.matchAll(/[、。！？, ]/gu)){
     const d=Math.abs(m.index+1-middle)
     if(d<distance&&d<words.length*.24){cut=m.index+1;distance=d}
   }
   if(/[\uD800-\uDBFF]/.test(words[cut-1]))cut++
   if(cut>=words.length)throw Error('読みを分割できません。')
   const a=render(words.slice(0,cut)),b=render(words.slice(cut))
   return {pcm:a.pcm.concat(b.pcm),sampleRate:a.sampleRate}
 }
 const {pcm,sampleRate}=render(text)
 // Open JTalk returns float samples at 16-bit PCM scale. Reduce the
 // sampling rate to 24 kHz to keep the per-page buffer small.
 const audio=new Float32Array(Math.floor(pcm.length/2))
 for(let i=0;i<audio.length;i++)audio[i]=Math.max(-1,Math.min(1,(pcm[i*2]+pcm[i*2+1])/65536))
 return {audio,sampling_rate:sampleRate/2}
}
async function generate({text,voice,speed}){
 await prepare(voice)
 const data=voice==='ojt_mei'?await lightVoice(text,speed):await model.speak(text,voice,speed)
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
   if(data.prime){
     await prepare(data.voice)
     self.postMessage({id:data.id,prime:true})
     return
   }
   const {samples,rate}=await generate(data)
   self.postMessage({id:data.id,rate,samples},[samples.buffer])
 }catch(e){self.postMessage({id:data.id,error:String(e?.message||e)})}
}
