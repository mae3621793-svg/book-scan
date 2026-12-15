// Japanese speech output. The book reader supplies phrases and receives
// position callbacks. Neither engine needs access to the PDF.
export const profiles={
 young:{pitch:1.06,pace:1.035,label:'若め'},
 adult:{pitch:1,pace:1,label:'大人'},
 senior:{pitch:.93,pace:.93,label:'シニア'}
}
export const extraVoices=[
 {id:'jf_alpha',name:'アルファ',gender:'female'},
 {id:'jf_tebukuro',name:'てぶくろ',gender:'female'},
 {id:'jf_nezumi',name:'ねずみ',gender:'female'},
 {id:'jf_gongitsune',name:'ごんぎつね',gender:'female'},
 {id:'jm_kumo',name:'くも',gender:'male'}
]
export const defaults=()=>({engine:'local',gender:'auto',age:'adult',voice:'',rate:1})
export const hasNative=()=>!!(globalThis.speechSynthesis&&globalThis.SpeechSynthesisUtterance)
function voiceGender(voice){
 const key=(voice.name+' '+voice.voiceURI).normalize('NFKC')
 if(/Kyoko|Kyōko|Sayaka|O[- ]?ren\b|Haruka|Ayumi|Nanami|Shiori|Mayu|Ichiro.*female|京子|きょうこ|おれん|女性|\bfemale\b/i.test(key))return 'female'
 if(/Otoya|Hattori|Ichiro|Keita|Daichi|Naoki|Masaru|おとや|服部|男性|\bmale\b/i.test(key))return 'male'
 return 'unknown'
}
export function nativeVoices(){
 if(!hasNative())return []
 const quality=v=>/premium|プレミアム/i.test(v.name+v.voiceURI)?4:
   /enhanced|高品質|拡張|neural|natural/i.test(v.name+v.voiceURI)?3:v.default?2:1
 const list=speechSynthesis.getVoices().filter(v=>/^ja(?:[-_]|$)/i.test(v.lang)&&v.localService===true)
 return list.sort((a,b)=>quality(b)-quality(a)).map(v=>({
   name:v.name,id:v.voiceURI||v.name,gender:voiceGender(v),native:v
 }))
}
export function available(options){
 const list=options.engine==='extra'?extraVoices:nativeVoices()
 return list.filter(v=>options.gender==='auto'||v.gender===options.gender)
}
export function chooseVoice(options){
 const list=available(options)
 return list.find(v=>v.id===options.voice)||list[0]
}
export const noVoice='この条件の日本語音声がありません。「声の設定」で端末の別の声か追加音声を選んでください。'

class SynthWorker{
 constructor(){
   this.cache=new Map()
   this.queue=new Map()
   this.length=0;this.id=0
 }
 key(words,options){return JSON.stringify([chooseVoice(options)?.id,options.age,options.rate,words])}
 ready(words,options){return this.cache.has(this.key(words,options))}
 make(words,options){
   const voice=chooseVoice(options)
   if(!voice)return Promise.reject(Error(noVoice))
   const key=this.key(words,options)
   if(this.cache.has(key))return Promise.resolve(this.cache.get(key))
   if(this.queue.has(key))return this.queue.get(key).promise
   const age=profiles[options.age]
   const speed=Math.max(.68,Math.min(1.7,options.rate*age.pace/age.pitch))
   const payload={voice:voice.id,speed,text:words,id:++this.id}
   let resolve,reject
   const promise=new Promise((ok,bad)=>{resolve=ok;reject=bad})
   this.queue.set(key,{key,promise,payload,resolve,reject})
   this.run()
   return promise
 }
 run(){
   if(this.pending||!this.queue.size)return
   const job=this.pending=this.queue.values().next().value
   const failure=()=>this.close('音声合成を開始できません。端末の声に切り替えるか、追加音声をもう一度取得してください。')
   try{
     if(!this.worker){
       const worker=this.worker=new Worker(new URL('./reader-synth.js',import.meta.url),{type:'module'})
       worker.onmessage=({data})=>{
         if(this.worker!==worker||this.pending?.payload.id!==data.id)return
         const job=this.pending
         this.pending=null
         clearTimeout(this.timer)
         this.queue.delete(job.key)
         if(data.error||!data.samples?.length)job.reject(Error('この文の音声を作れませんでした。本文を確認するか、端末の声をお試しください。'))
         else{
           this.cache.set(job.key,data)
           this.length+=data.samples.byteLength
           while(this.length>40*1024*1024&&this.cache.size>1){
             const key=this.cache.keys().next().value
             this.length-=this.cache.get(key).samples.byteLength
             this.cache.delete(key)
           }
           job.resolve(data)
         }
         this.run()
       }
       worker.onerror=event=>{event.preventDefault();if(this.worker===worker)failure()}
     }
     this.timer=setTimeout(failure,180000)
     this.worker.postMessage(job.payload)
   }catch{failure()}
 }
 close(reason='音声の準備を中止しました。'){
   clearTimeout(this.timer);this.worker?.terminate()
   this.worker=null;this.pending=null
   for(const job of this.queue.values())job.reject(Error(reason))
   this.queue.clear();this.cache.clear();this.length=0
 }
}

// Some embedded browsers can play audio elements but do not provide
// Web Audio. Make an in-memory mono WAV for those devices.
function wave(samples,rate){
 const bytes=new ArrayBuffer(44+2*samples.length)
 const out=new DataView(bytes)
 const label=(offset,text)=>{for(let i=0;i<text.length;i++)out.setUint8(offset+i,text.charCodeAt(i))}
 label(0,'RIFF');out.setUint32(4,bytes.byteLength-8,true);label(8,'WAVEfmt ')
 out.setUint32(16,16,true);out.setUint16(20,1,true);out.setUint16(22,1,true)
 out.setUint32(24,rate,true);out.setUint32(28,2*rate,true)
 out.setUint16(32,2,true);out.setUint16(34,16,true);label(36,'data')
 out.setUint32(40,2*samples.length,true)
 for(let i=0;i<samples.length;i++)out.setInt16(44+2*i,Math.max(-1,Math.min(1,samples[i]))*32767,true)
 return URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
}

export class Narrator{
 constructor(){
   this.epoch=0;this.extra=new SynthWorker()
 }
 ensureAudio(){
   if(!this.context||this.context.state==='closed'){
     const Context=window.AudioContext||window.webkitAudioContext
     if(Context)try{this.context=new Context()}catch{}
     if(!this.context||this.context.state==='closed'){
       this.context=null
       if(!this.audio){
         this.audio=new Audio()
         this.audio.setAttribute('playsinline','')
         this.audio.src=this.recording=wave(new Float32Array(240),24000)
         this.audio.play().catch(()=>{})
       }
       return null
     }
   }
   const c=this.context
   if(c.state!=='running')c.resume().catch(()=>{})
   // Unlock playback while processing the tap, before any asynchronous
   // model work, including page preparation on mobile browsers.
   const node=c.createBufferSource()
   node.buffer=c.createBuffer(1,1,c.sampleRate)
   node.connect(c.destination);node.start()
   return c
 }
 releaseMedia(){
   const media=this.audio
   if(!media)return
   media.onended=media.onplaying=media.onerror=media.onloadedmetadata=null
   media.pause()
   if(this.recording){URL.revokeObjectURL(this.recording);this.recording=null}
 }
 playMedia(data,events,from,pitch,onError,onEnd){
   this.releaseMedia()
   const media=this.audio
   const error=()=>onError('この環境では追加音声を再生できません。端末の日本語の声か、別のブラウザをお試しください。')
   media.onended=onEnd;media.onerror=error
   media.onloadedmetadata=()=>{
     if(from)media.currentTime=Math.max(0,Math.min(from,media.duration-.04))
     media.preservesPitch=false;media.playbackRate=pitch
   }
   this.report=()=>{
     if(media.readyState>=1)events.position?.(0,media.currentTime,media.duration)
   }
   media.onplaying=()=>{
     media.onplaying=null;clearTimeout(this.timer)
     events.start?.();this.interval=setInterval(this.report,350)
   }
   this.timer=setTimeout(error,9000)
   media.src=this.recording=wave(data.samples,data.rate)
   media.play().catch(error)
 }
 stop(){
   this.epoch++
   this.releaseMedia()
   clearInterval(this.interval);clearTimeout(this.timer)
   if(this.utterance){
     this.utterance.onend=this.utterance.onerror=this.utterance.onboundary=null
     this.utterance=null
     speechSynthesis.cancel()
     if(speechSynthesis.paused)speechSynthesis.resume()
   }
   if(this.source){
     this.source.onended=null
     try{this.source.stop()}catch{}
     this.source.disconnect();this.source=null
   }
   this.report=null
 }
 close(){
   this.stop();this.extra.close()
   if(this.audio){this.audio.removeAttribute('src');this.audio=null}
   this.context?.close().catch(()=>{})
   this.context=null
 }
 // resume includes a media offset for generated speech, and a text
 // boundary for system speech. Cancelled events cannot advance the book.
 speak(words,options,resume,events){
   this.stop()
   const id=this.epoch
   const onError=msg=>{
     if(this.epoch!==id)return
     this.stop();events.error(msg)
   }
   const onEnd=()=>{
     if(this.epoch!==id)return
     this.epoch++
     clearInterval(this.interval);clearTimeout(this.timer)
     this.releaseMedia();this.report=null;this.utterance=null
     this.source?.disconnect();this.source=null
     events.end()
   }
   if(!words.trim()){queueMicrotask(onEnd);return}
   const voice=chooseVoice(options)
   if(!voice){onError(noVoice);return}
   const age=profiles[options.age]
   try{
     if(options.engine==='extra'){
       const ctx=this.ensureAudio()
       events.loading?.()
       this.extra.make(words,options).then(data=>{
         if(id!==this.epoch)return
         if(!ctx){this.playMedia(data,events,resume,age.pitch,onError,onEnd);return}
         if(ctx.state!=='running')throw Error('音声が停止中です。もう一度再生してください。')
         const buffer=ctx.createBuffer(1,data.samples.length,data.rate)
         buffer.copyToChannel(data.samples,0)
         const source=this.source=ctx.createBufferSource()
         source.buffer=buffer
         source.playbackRate.value=age.pitch
         source.connect(ctx.destination)
         const from=Math.max(0,Math.min(resume||0,buffer.duration-.04))
         const started=ctx.currentTime
         this.report=()=>{
           if(this.epoch!==id)return
           const seconds=Math.min(buffer.duration,from+(ctx.currentTime-started)*age.pitch)
           events.position?.(0,seconds,buffer.duration)
         }
         source.onended=onEnd
         source.start(0,from)
         events.start?.();this.interval=setInterval(this.report,350)
       }).catch(e=>onError(e.message))
       return
     }
     const u=this.utterance=new SpeechSynthesisUtterance(words)
     u.voice=voice.native
     u.lang=voice.native.lang||'ja-JP'
     u.rate=options.rate*age.pace*.97
     u.pitch=age.pitch
     let started=false
     const start=()=>{
       if(started||id!==this.epoch)return
       started=true;clearTimeout(this.timer);events.start?.()
     }
     u.onstart=start
     u.onboundary=e=>{
       if(id!==this.epoch)return
       start()
       if(Number.isInteger(e.charIndex)&&e.charIndex>=0&&e.charIndex<words.length)
         events.position?.(e.charIndex,0)
     }
     u.onend=onEnd
     u.onerror=()=>onError('端末の音声を再生できません。日本語の声を選び直して、再生を押してください。')
     this.timer=setTimeout(()=>{
       if(!speechSynthesis.speaking)onError('もう一度、再生を押してください。')
     },6500)
     if(speechSynthesis.paused)speechSynthesis.resume()
     speechSynthesis.speak(u)
   }catch(e){onError(e.message)}
 }
}
