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
const lightVoices=[{id:'ojt_mei',name:'メイ',gender:'female'}]
export const defaults=()=>({engine:'local',gender:'auto',age:'adult',voice:'',rate:1})
export const hasNative=()=>!!(globalThis.speechSynthesis&&globalThis.SpeechSynthesisUtterance)
const iOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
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
 let voices
 try{voices=speechSynthesis.getVoices()}catch{return []}
 // WebKit can hide the entire voice list. Its iOS synthesizer can
 // still select the system voice by language without a voice object.
 if(!voices.length&&iOS)return [{name:'日本語（端末の標準）',id:'ja-JP-system',gender:'unknown'}]
 const list=voices.filter(v=>/^ja(?:[-_]|$)/i.test(v.lang)&&v.localService===true)
 return list.sort((a,b)=>quality(b)-quality(a)).map(v=>({
   name:v.name,id:v.voiceURI||v.name,gender:voiceGender(v),native:v
 }))
}
export function available(options){
 const list=options.engine==='extra'?extraVoices:options.engine==='light'?lightVoices:nativeVoices()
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
 remember(key,data){
   if(this.cache.has(key))return
   this.cache.set(key,data)
   this.length+=data.samples.byteLength
   while(this.length>40*1024*1024&&this.cache.size>1){
     const first=this.cache.keys().next().value
     this.length-=this.cache.get(first).samples.byteLength
     this.cache.delete(first)
   }
 }
 restore(clips){
   if(!Array.isArray(clips))return
   for(const [key,data] of clips){
     if(typeof key==='string'&&data?.rate===24000&&data.samples instanceof Float32Array&&
        data.samples.length>0&&data.samples.byteLength<=6*1024*1024)this.remember(key,data)
   }
 }
 // Begin loading the installed voice and dictionary during PDF extraction.
 // Warming the worker never opens an audio output or requests new packs.
 prime(options){
   if(options.engine==='local'||this.worker)return
   this.make('',options,true).catch(()=>{})
 }
 make(words,options,prime=false){
   const voice=chooseVoice(options)
   if(!voice)return Promise.reject(Error(noVoice))
   const key=this.key(words,options)
   if(this.cache.has(key))return Promise.resolve(this.cache.get(key))
   if(this.queue.has(key))return this.queue.get(key).promise
   const age=profiles[options.age]
   const speed=Math.max(.68,Math.min(1.7,options.rate*age.pace/age.pitch))
   const payload={voice:voice.id,speed,text:words,id:++this.id,prime}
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
         if(data.prime)job.resolve()
         else if(data.error||!data.samples?.length)job.reject(Error('この文の音声を作れませんでした。本文を確認するか、端末の声をお試しください。'))
         else{
           this.remember(job.key,data)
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
 systemSpeech(words,voice,options){
   const age=profiles[options.age]
   const u=new SpeechSynthesisUtterance(words)
   if(voice.native)u.voice=voice.native
   u.lang=voice.native?.lang||'ja-JP'
   u.volume=1
   u.rate=options.rate*age.pace*.97
   u.pitch=age.pitch
   return u
 }
 // Submit exactly one following system utterance after the current
 // one starts. No bookmark or highlight moves until the actual handoff.
 queueNext(words,options){
   if(!words||!this.utterance||this.queued||!hasNative())return
   try{
     if(!speechSynthesis.speaking||speechSynthesis.paused||speechSynthesis.pending!==false)return
     const voice=chooseVoice(options)
     if(!voice)return
     const u=this.systemSpeech(words,voice,options)
     const slot=this.queued={key:this.extra.key(words,options),u}
     u.onstart=()=>{slot.started=true}
     u.onerror=u.onend=()=>{slot.expired=true}
     speechSynthesis.speak(u)
   }catch{this.queued=null}
 }
 playbackSession(){
   try{
     const session=navigator.audioSession
     if(session&&session.type!=='playback'){
       this.previousType=session.type
       session.type='playback'
     }
   }catch{}
 }
 // A first page without text may require seconds of OCR. Activate
 // the intended engine in the actual tap, before that asynchronous work.
 prepare(options,deferred=false){
   this.playbackSession()
   if(options.engine!=='local'){
     try{this.ensureAudio()}catch{}
     if(!this.audio||iOS){
       try{
         this.audio??=new Audio()
         this.audio.setAttribute('playsinline','')
         this.audio.preload='auto'
         this.audio.src=this.recording=wave(new Float32Array(2400),24000)
         this.audio.play().catch(()=>{})
       }catch{}
     }
   }else if(iOS&&deferred&&hasNative()){
     try{
       const u=new SpeechSynthesisUtterance('　')
       u.lang='ja-JP';u.volume=0
       speechSynthesis.speak(u)
       speechSynthesis.cancel()
     }catch{}
   }
 }
 ensureAudio(){
   if(!this.context||this.context.state==='closed'){
     const Context=window.AudioContext||window.webkitAudioContext
     if(Context)try{this.context=new Context()}catch{}
     if(!this.context||this.context.state==='closed'){
       this.context=null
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
   if(this.recording){
     media.removeAttribute('src')
     URL.revokeObjectURL(this.recording);this.recording=null
   }
 }
 clearOutput(){
   this.releaseMedia()
   clearInterval(this.interval);clearTimeout(this.timer)
   if(this.source){
     this.source.onended=null
     try{this.source.stop()}catch{}
     this.source.disconnect();this.source=null
   }
   this.report=null
 }
 // Prefer a regular audio element on iPhone. A suspended audio context
 // can exist even when audio output through the media player works.
 playSamples(data,events,resume,pitch,onError,onEnd,preferMedia){
   const id=this.epoch,duration=data.samples.length/data.rate
   const outputs=preferMedia||iOS||!this.context||this.context.state!=='running'?['media','context']:['context','media']
   let cursor=Math.max(0,Math.min(resume||0,duration-.04)),attempt=0,started=false
   const play=()=>{
     const token=++attempt
     this.clearOutput()
     const active=()=>id===this.epoch&&token===attempt
     const fail=()=>{
       if(!active())return
       if(outputs.length&&!document.hidden){play();return}
       onError('音声が開始できませんでした。再生をもう一度押すか、「声の設定」で音を確認してください。')
     }
     const from=cursor
     const monitor=clock=>{
       if(!active())return
       clearTimeout(this.timer)
       let last=performance.now()
       this.report=()=>{
         if(!active())return
         const t=Math.min(clock(),duration)
         if(t>cursor){
           cursor=t;last=performance.now()
           events.position?.(0,t,duration)
         }else if(performance.now()-last>2800)fail()
       }
       this.interval=setInterval(this.report,300)
       if(!started){started=true;events.start?.()}
     }
     const end=()=>{if(active())onEnd()}
     this.timer=setTimeout(fail,4000)
     try{
       if(outputs.shift()==='media'){
         const media=this.audio??=new Audio()
         media.setAttribute('playsinline','')
         media.muted=false
         media.onended=end;media.onerror=fail
         media.onloadedmetadata=()=>{
           if(!active())return
           try{
             if(from)media.currentTime=from
             media.preservesPitch=false;media.playbackRate=pitch
           }catch{fail()}
         }
         media.onplaying=()=>{
           if(!active())return
           media.onplaying=null
           monitor(()=>media.currentTime)
         }
         media.src=this.recording=wave(data.samples,data.rate)
         media.play().catch(fail)
       }else{
         const ctx=this.ensureAudio()
         if(!ctx){fail();return}
         const start=()=>{
           if(!active())return
           if(ctx.state!=='running'){fail();return}
           const buffer=ctx.createBuffer(1,data.samples.length,data.rate)
           buffer.copyToChannel(data.samples,0)
           const source=this.source=ctx.createBufferSource()
           source.buffer=buffer
           source.playbackRate.value=pitch
           source.connect(ctx.destination)
           const when=ctx.currentTime
           source.onended=end
           source.start(0,from)
           monitor(()=>from+(ctx.currentTime-when)*pitch)
         }
         if(ctx.state==='running')start()
         else ctx.resume().then(start).catch(fail)
       }
     }catch{fail()}
   }
   play()
 }
 stop(){
   this.epoch++
   this.clearOutput()
   if(this.utterance||this.queued){
     for(const u of [this.utterance,this.queued?.u])if(u)u.onstart=u.onend=u.onerror=u.onboundary=null
     this.utterance=this.queued=null
     speechSynthesis.cancel()
     if(speechSynthesis.paused)speechSynthesis.resume()
   }
 }
 close(){
   this.stop();this.extra.close()
   if(this.audio){this.audio.removeAttribute('src');this.audio=null}
   this.context?.close().catch(()=>{})
   this.context=null
   if(this.previousType){
     try{if(navigator.audioSession.type==='playback')navigator.audioSession.type=this.previousType}catch{}
     this.previousType=null
   }
 }
 // resume includes a media offset for generated speech, and a text
 // boundary for system speech. Cancelled events cannot advance the book.
 speak(words,options,resume,events){
   const slot=this.queued
   const reuse=options.engine==='local'&&!this.utterance&&slot&&!slot.expired&&slot.key===this.extra.key(words,options)
   if(reuse)this.queued=null
   this.stop()
   const id=this.epoch
   const onError=msg=>{
     if(this.epoch!==id)return
     this.stop();events.error(msg)
   }
   const onEnd=()=>{
     if(this.epoch!==id)return
     this.epoch++
     this.clearOutput();this.utterance=null
     events.end()
   }
   if(!words.trim()){queueMicrotask(onEnd);return}
   const voice=chooseVoice(options)
   if(!voice){onError(noVoice);return}
   const age=profiles[options.age]
   try{
     this.playbackSession()
     if(options.engine!=='local'){
       const output=data=>{
         if(id!==this.epoch)return
         this.playSamples(data,events,resume,age.pitch,onError,onEnd,options.engine==='light')
       }
       // Keep complete sentences together so a slow synthesizer
       // cannot cause an unexpected pause in the middle of a thought.
       const cached=this.extra.cache.get(this.extra.key(words,options))
       if(cached)output(cached)
       else{
         events.loading?.()
         if(events.gesture||!this.context&&!this.audio)this.prepare(options)
         this.extra.make(words,options).then(output).catch(e=>onError(e.message))
       }
       return
     }
     const u=this.utterance=reuse?slot.u:this.systemSpeech(words,voice,options)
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
     const fail=()=>onError('端末の声が開始できませんでした。「声の設定」で試聴するか、別の声を選んでください。')
     // Some engines report speaking=true for queued, inaudible requests.
     // Never count an end without a start/boundary as a completed sentence.
     u.onend=()=>started?onEnd():fail()
     u.onerror=fail
     this.timer=setTimeout(fail,6500)
     if(speechSynthesis.paused)speechSynthesis.resume()
     if(!reuse)speechSynthesis.speak(u)
     else if(slot.started)start()
   }catch(e){onError(e.message)}
 }
}
