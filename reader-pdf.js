import {measurePage,createOcrImage,firstColumns,nativeRows,recognized} from './reader-layout.js'
import {LineReader} from './reader-lines.js'
import {normalize,splitPhrases,joinLines} from './reader-text.js'

const asset=p=>new URL(p,import.meta.url).href
export async function identify(file){
 const limit=96*1024*1024
 const src=file.size>limit?new Blob([file.slice(0,65536),file.slice(file.size/2,file.size/2+65536),file.slice(-65536)]):file
 const hash=await crypto.subtle.digest('SHA-256',await src.arrayBuffer())
 return file.size+'-'+[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')
}
let engineScript
function loadOcr(){
 if(globalThis.Tesseract)return Promise.resolve()
 return engineScript??=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src=asset('tesseract.min.js');script.onload=resolve
  script.onerror=()=>{engineScript=null;reject(Error('文字認識を読み込めません。オンラインで一度開き直してください。'))}
  document.head.append(script)
 })
}
function validText(t){
 return /[\p{L}]/u.test(t)&&!t.includes('\uFFFD')&&
  (t.match(/[\uE000-\uF8FF]/gu)?.length||0)<Math.max(1,t.length*.06)
}
// Only replace a hidden OCR layer. Real, visible PDF text stays intact.
async function scannedLayer(page,ops){
 try{
   const list=await page.getOperatorList()
   let image=false,invisible=false,mode=0
   const saved=[]
   for(const [i,op] of list.fnArray.entries()){
     if(op===ops.paintImageXObject||op===ops.paintInlineImageXObject)image=true
     else if(op===ops.setTextRenderingMode)mode=list.argsArray[i][0]
     else if(op===ops.save)saved.push(mode)
     else if(op===ops.restore)mode=saved.pop()??0
     else if(op===ops.showText||op===ops.showSpacedText){
       if(mode!==3)return false
       invisible=true
     }
   }
   return image&&invisible
 }catch{return false}
}
export class PdfBook{
 constructor({enhance=false}={}){
   this.enhance=enhance
   this.closed=false
   this.pending=Promise.resolve()
 }
 async open(file,password){
   const lib=this.lib=await import('./pdf-reader.js')
   if(this.closed)throw Error('closed')
   lib.GlobalWorkerOptions.workerSrc=asset('pdf-worker.js')
   this.file=file
   const params={isEvalSupported:false,useWasm:false,useWorkerFetch:false,stopAtErrors:false}
   if(file.size>96*1024*1024){
     this.url=URL.createObjectURL(file)
     params.url=this.url
   }else params.data=new Uint8Array(await file.arrayBuffer())
   if(this.closed)throw Error('closed')
   this.task=lib.getDocument(params)
   if(password)this.task.onPassword=password
   this.doc=await this.task.promise
   this.total=this.doc.numPages
   if(!this.total)throw Error('ページがありません。')
   return this
 }
 async close(){
   this.closed=true;this.lines?.close()
   if(this.url)URL.revokeObjectURL(this.url)
   try{await this.worker?.terminate()}catch{}
   try{await this.task?.destroy()}catch{}
 }
 async ocr(canvas,vertical,layout,progress,lead){
   await loadOcr()
   if(this.closed)throw Error('closed')
   const lang=vertical?'jpn_vert':'jpn'
   this.progress=progress
   let timer
   try{
     const job=async()=>{
       if(!this.worker){
         this.worker=await Tesseract.createWorker(lang,1,{
           workerPath:asset('ocr-worker.js'),workerBlobURL:false,
           corePath:asset('ocr-core.js'),langPath:asset('.'),
           cacheMethod:'none',gzip:false,errorHandler:()=>{},
           logger:event=>{
             if(event.status==='recognizing text')this.progress?.('文字認識中　'+Math.round(event.progress*100)+'%')
           }
         })
       }else if(this.lang!==lang)await this.worker.reinitialize(lang)
       this.lang=lang
       if(this.closed){await this.worker.terminate();throw Error('closed')}
       await this.worker.setParameters({tessedit_pageseg_mode:vertical?'5':'6',user_defined_dpi:'250'})
       const w=canvas.width,h=canvas.height
       const read=async(start,end)=>{
         const clipped=start!==0||end!==w
         const image=clipped?document.createElement('canvas'):canvas
         let data
         try{
           if(clipped){
             image.width=end-start+24;image.height=h
             const ctx=image.getContext('2d')
             ctx.fillStyle='white';ctx.fillRect(0,0,image.width,h)
             ctx.drawImage(canvas,start,0,end-start,h,12,0,end-start,h)
           }
           ;({data}=await this.worker.recognize(image,{},{text:true,blocks:true}))
         }finally{if(clipped)image.width=image.height=0}
         if(this.closed)throw Error('closed')
         // Recognition, figure masks, and optional per-line refinement
         // must all use the coordinates of the original full-size page.
         if(clipped)for(const block of data.blocks||[])for(const p of block.paragraphs||[])for(const line of p.lines||[]){
           for(const {bbox} of [line,...(line.words||[])]){
             bbox.x0+=start-12;bbox.x1+=start-12
           }
         }
         let enhanced=0,unavailable=false
         if(this.enhance&&!this.closed){
           this.lines??=new LineReader()
           try{enhanced=await this.lines.enhance(data,canvas,vertical,progress)}
           catch{this.lines.close();unavailable=true}
         }
         return {...recognized(data,vertical,layout,w,h),enhanced,unavailable}
       }
       const cut=lead&&vertical&&firstColumns(canvas,layout)
       if(!cut)return read(0,w)
       const head=await read(cut,w)
       if(!head.text||head.confidence<48)return read(0,w)
       // Withhold the last phrase. It may continue across the cut.
       // The final text reuses these very same OCR rows, so playing
       // the beginning now cannot repeat or replace a spoken phrase.
       const phrases=splitPhrases(head.text).slice(0,-1)
       if(phrases.length)lead({phrases,method:'ocr',partial:true,vertical,review:head.review,enhanced:head.enhanced})
       const rest=await read(0,cut)
       const rows=[...head.rows,...rest.rows]
       return {rows,vertical,text:joinLines(rows),review:head.review+rest.review,
        enhanced:head.enhanced+rest.enhanced,unavailable:head.unavailable||rest.unavailable,
        confidence:Math.round((head.confidence*head.rows.length+rest.confidence*rest.rows.length)/rows.length)}
     }
     return await Promise.race([job(),new Promise((_,reject)=>{
       timer=setTimeout(()=>reject(Error('文字認識に時間がかかっています。もう一度お試しください。')),120000)
     })])
   }catch(error){
     try{await this.worker?.terminate()}catch{}
     this.worker=null;this.lines?.close()
     throw error
   }finally{clearTimeout(timer);this.progress=null}
 }
 // One raster and OCR job at a time to keep the memory footprint bounded.
 extract(n,mode='auto',progress,lead){
   const run=()=>this.inspect(n,mode,progress,lead)
   const result=this.pending.then(run,run)
   this.pending=result.catch(()=>{})
   return result
 }
 async inspect(n,mode,progress,lead){
   if(this.closed)throw Error('closed')
   if(n<1||n>this.total)throw Error('指定したページがありません。')
   const page=await this.doc.getPage(n),canvas=document.createElement('canvas')
   try{
     const view=page.getViewport({scale:1})
     const text=await page.getTextContent({includeMarkedContent:true}).catch(()=>({items:[],styles:{}}))
     const tree=await page.getStructTree().catch(()=>null)
     const hasText=mode==='auto'&&text.items.some(t=>t.str?.trim())
     const rescan=!!(hasText&&this.enhance&&await scannedLayer(page,this.lib.OPS))
     const native=hasText&&!rescan
     const raster=async target=>{
       const v=page.getViewport({scale:Math.min(5,target/Math.max(view.width,view.height))})
       canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height)
       const ctx=canvas.getContext('2d',{willReadFrequently:true})
       await page.render({canvasContext:ctx,viewport:v,background:'white'}).promise
     }
     progress?.('紙面を確認中…')
     await raster(native?1050:1900)
     let layout=measurePage(canvas)
     let result
     let fallback
     if(rescan)fallback={...nativeRows(text,tree,view,this.lib,layout),method:'text'}
     if(native){
       const rows=nativeRows(text,tree,view,this.lib,layout)
       if(validText(rows.text)||rows.excluded||rows.kept===0||
          !text.items.some(t=>/\p{L}/u.test(t.str||''))){
         result={...rows,method:'text'}
       }
     }
     if(!result){
       if(mode==='auto'&&(layout.count<layout.w*layout.h*.00035||
          (layout.glyphs<8&&layout.boxes.length))){
         result={text:'',vertical:layout.vertical,method:'skip'}
       }else{
         if(native)await raster(1900)
         if(typeof Scan!=='undefined'&&canvas.height>canvas.width&&mode!=='plain'){
           const state=Scan.initial(canvas,null,0,false,{single:true})
           const out=Scan.flatten(Scan.pixels(canvas),state.mesh,2,1900,state.stats[2])
           canvas.width=out.width;canvas.height=out.height
           canvas.getContext('2d').drawImage(out,0,0);out.width=out.height=0
           layout=measurePage(canvas)
         }
         const vertical=mode==='auto'?layout.vertical:mode==='vertical'
         progress?.((vertical?'縦書き':'横書き')+'を文字認識中…')
         if(mode!=='plain')createOcrImage(canvas,layout,vertical)
         if(this.closed)throw Error('closed')
         try{
           const preview=mode==='auto'&&!fallback?lead:null
           result={...await this.ocr(canvas,vertical,layout,progress,preview),method:'ocr'}
         }catch(error){
           if(!fallback?.text||this.closed)throw error
           result={...fallback,unavailable:true}
         }
         if(fallback?.text&&(!result.enhanced||result.text.length<fallback.text.length*.78))result=fallback
       }
     }
     const clean=normalize(result.text)
     const phrases=splitPhrases(clean)
     return {n,mode,method:phrases.length?result.method:'skip',vertical:result.vertical,
       text:clean,phrases,confidence:result.confidence,figures:layout.boxes.filter(r=>!r.margin).length,
       enhanced:result.enhanced||0,unavailable:!!result.unavailable,review:result.review||0,
       skipped:phrases.length===0}
   }finally{canvas.width=canvas.height=0;page.cleanup()}
 }
 async preview(n){
   const page=await this.doc.getPage(n)
   const c=document.createElement('canvas')
   try{
     const r=page.getViewport({scale:1})
     const v=page.getViewport({scale:Math.min(4,1540/Math.max(r.width,r.height))})
     c.width=Math.ceil(v.width);c.height=Math.ceil(v.height)
     await page.render({canvasContext:c.getContext('2d'),viewport:v,background:'white'}).promise
     return c
   }catch(e){c.width=c.height=0;throw e}
   finally{page.cleanup()}
 }
}
