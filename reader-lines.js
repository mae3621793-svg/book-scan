import {normalize,prose} from './reader-text.js'

// Select line crops (not photos or table cells). Vertical lines are
// turned counter-clockwise to match the line model's input orientation.
function cropLine(c,canvas,line,vertical){
 const raw=normalize(line.text)
 if(line.confidence<32||raw.length>49||raw.length<2||!prose(raw))return
 let {x0,y0,x1,y1}=line.bbox
 const words=line.words||[]
 if(words.length){
   const lo=vertical?'y0':'x0',hi=vertical?'y1':'x1'
   const start=Math.min(...words.map(w=>w.bbox[lo])),end=Math.max(...words.map(w=>w.bbox[hi]))
   if(vertical){y0=Math.max(y0,start);y1=Math.min(y1,end)}
   else{x0=Math.max(x0,start);x1=Math.min(x1,end)}
 }
 const length=vertical?y1-y0:x1-x0,extent=vertical?x1-x0:y1-y0
 if(length<extent*1.4||extent<6||length/extent>54)return
 const margin=Math.min(4,Math.round(extent*.085))
 x0=Math.max(0,x0-margin);y0=Math.max(0,y0-margin)
 x1=Math.min(canvas.width,x1+margin);y1=Math.min(canvas.height,y1+margin)
 if(x1<=x0||y1<=y0)return
 const ctx=c.getContext('2d',{willReadFrequently:true})
 ctx.save()
 if(vertical){ctx.translate(0,24);ctx.rotate(-Math.PI/2)}
 ctx.drawImage(canvas,x0,y0,x1-x0,y1-y0,0,0,vertical?24:384,vertical?384:24)
 ctx.restore()
 return ctx.getImageData(0,0,384,24).data.buffer
}
function refine(line,row){
 const text=normalize(row.s).replace(/^[↓→⇒↳✓]\s*/u,'')
 const original=normalize(line.text)
 // Never let an empty, truncated or repetitious guess replace the
 // initial result. Shorten nothing when both readers disagree strongly.
 if(!prose(text)||text.length>=50||/(.)\1{4}/u.test(text))return
 if(text.length<original.length*.58||text.length>original.length*1.55+2)return
 if(line.confidence>72&&original.length>12&&text.length<original.length*.87)return
 if(row.uncertain>Math.max(1,text.length*.09)||row.confidence<77)return
 if(line.confidence>=90&&row.uncertain&&original!==text&&!/^[→↓]/u.test(row.s))return
 line.enhanced=text
 line.confidence=row.confidence
}
export class LineReader{
 async enhance(data,canvas,vertical,progress){
   const lines=[],images=[],c=document.createElement('canvas')
   c.width=384;c.height=24
   for(const block of data.blocks||[])for(const p of block.paragraphs||[])for(const line of p.lines||[]){
     const image=cropLine(c,canvas,line,vertical)
     if(!image)continue
     lines.push(line);images.push(image)
   }
   c.width=c.height=0
   if(!images.length)return 0
   if(!this.worker)this.worker=new Worker(new URL('./reader-recognize.js',import.meta.url),{type:'module'})
   const worker=this.worker
   progress?.('日本語の認識を強化中…')
   const rows=await new Promise((resolve,reject)=>{
     this.reject=reject
     worker.onmessage=({data})=>{
       if(data.error)reject(Error('recognizer'))
       else if(data.rows)resolve(data.rows)
       else progress?.('日本語を再確認中　'+data.completed+' / '+images.length+' 行')
     }
     worker.onerror=e=>{e.preventDefault();reject(Error('recognizer'))}
     worker.postMessage(images,images)
   }).finally(()=>{this.reject=null;worker.onmessage=null;worker.onerror=null})
   rows.forEach((row,i)=>refine(lines[i],row))
   return lines.filter(l=>l.enhanced).length
 }
 close(){
   this.worker?.terminate();this.worker=null
   this.reject?.(Error('closed'))
 }
}
