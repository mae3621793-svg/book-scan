// On-device transcription of a single printed line using the Japanese
// National Diet Library's PARSeq weights. No page ever leaves the device.
const base=new URL('./ocr-data/',import.meta.url).href
let runtime,recognizer,characters
async function init(){
 const ort=runtime=await import('./ocr-data/ort.wasm.min.mjs')
 ort.env.wasm.numThreads=1
 ort.env.wasm.wasmPaths=base
 ort.env.logLevel='error'
 const config=await fetch(base+'NDLmoji.yaml').then(r=>r.text())
 characters=Array.from(JSON.parse(config.match(/charset_train: (".*")/)[1]))
 if(characters.length!==7141)throw Error('Unknown character set')
 recognizer=await ort.InferenceSession.create(base+'parseq-ndl-24x384-50-tiny-278epoch-261124.onnx',{
   executionProviders:['wasm'],enableCpuMemArena:false
 })
}
async function decode(image){
 const pixels=new Uint8ClampedArray(image),n=24*384
 const input=new Float32Array(3*n)
 for(let c=0;c<3;c++)for(let i=0;i<n;i++)input[c*n+i]=pixels[4*i+c]/127.5-1
 const tensor=new runtime.Tensor('float32',input,[1,3,24,384])
 const outputs=await recognizer.run({[recognizer.inputNames[0]]:tensor})
 const logits=outputs[recognizer.outputNames[0]]
 const raw=logits.data,size=logits.dims.at(-1)
 let s='',uncertain=0,certainty=0
 for(let i=0;i<raw.length;i+=size){
   let best=i
   for(let j=i+1;j<i+size;j++)if(raw[j]>raw[best])best=j
   if(best===i)break
   const ch=characters[best-i-1]
   if(ch==null)break
   let denom=0
   for(let j=i;j<i+size;j++)denom+=Math.exp(raw[j]-raw[best])
   if(denom>1.4)uncertain++
   s+=ch;certainty+=1/denom
 }
 tensor.dispose();logits.dispose()
 return {s,uncertain,confidence:Math.round(100*certainty/Math.max(1,Array.from(s).length))}
}
self.onmessage=async e=>{
 try{
   if(!recognizer)await init()
   const rows=[]
   for(const image of e.data){
     rows.push(await decode(image))
     self.postMessage({completed:rows.length})
   }
   self.postMessage({rows})
 }catch{self.postMessage({error:true})}
}
