// Reader data is separate from the scanner and from the optional voice cache.
const prefix='book-listen.v1.'
const memory=new Map()
export function read(key,fallback=null){
 try{
  const value=localStorage.getItem(prefix+key)
  if(value!==null)return JSON.parse(value)
 }catch{}
 return memory.get(key)??fallback
}
export function save(key,value){
 memory.set(key,value)
 try{
  if(value==null)localStorage.removeItem(prefix+key)
  else localStorage.setItem(prefix+key,JSON.stringify(value))
  return true
 }catch{return false}
}
export const bookmark=id=>read('position.'+id,{n:1,index:0,offset:0,seconds:0,done:false})
export const edited=(id,n)=>read('edit.'+id+'.'+n)

let opening
function open(){
 if(!opening)opening=new Promise((resolve,reject)=>{
   const req=indexedDB.open('book-listen-v1',1)
   req.onupgradeneeded=()=>{
     req.result.createObjectStore('current')
     req.result.createObjectStore('pages')
   }
   req.onsuccess=()=>{
     req.result.onversionchange=()=>{req.result.close();opening=null}
     resolve(req.result)
   }
   req.onerror=()=>reject(req.error)
   req.onblocked=()=>reject(Error('端末の保存領域を開けません。'))
 }).catch(e=>{opening=null;throw e})
 return opening
}
async function transaction(names,mode,request){
 const db=await open()
 return new Promise((resolve,reject)=>{
   const tx=db.transaction(names,mode)
   const result=request(name=>tx.objectStore(name))
   tx.oncomplete=()=>resolve(result?.result)
   tx.onabort=()=>reject(tx.error)
   tx.onerror=()=>reject(tx.error)
 })
}
const chunkSize=4*1024*1024
export async function readLast(){
 const getPart=key=>transaction('current','readonly',get=>get('current').get(key))
 const item=await getPart('book')
 if(!item?.ready)return null
 const parts=[]
 for(let i=0;i<item.parts;i++){
   const bytes=await getPart(item.version+'-'+i)
   if(!bytes?.byteLength)return null
   parts.push(new Blob([bytes]))
 }
 const file=new File(parts,item.name,{type:'application/pdf',lastModified:item.time})
 return file.size===item.size?{id:item.id,file}:null
}
export async function remember(file,id){
 // WebKit can reject Blob/File writes in IndexedDB. Keep binary chunks
 // small, and only make a book available once the last piece commits.
 const version=crypto.getRandomValues(new Uint32Array(4)).join('-')
 const data=file&&{id,version,name:file.name,size:file.size,time:file.lastModified,parts:Math.ceil(file.size/chunkSize)}
 await transaction(['current','pages'],'readwrite',get=>{
   get('pages').clear();get('current').clear()
   if(data)get('current').put(data,'book')
 })
 if(!data)return
 for(let i=0;i<data.parts;i++){
   const bytes=await file.slice(i*chunkSize,(i+1)*chunkSize).arrayBuffer()
   let current=false
   await transaction('current','readwrite',get=>{
     const target=get('current'),req=target.get('book')
     req.onsuccess=()=>{
       current=req.result?.version===version
       if(!current)return
       target.put(bytes,version+'-'+i)
       if(i===data.parts-1)target.put({...data,ready:true},'book')
     }
   })
   if(!current)return
 }
}
const pageKey=(id,n)=>'v1.'+id+'.'+n
export function pageCache(id,n){
 return transaction('pages','readonly',get=>get('pages').get(pageKey(id,n)))
}
export function cachePage(id,page){
 // A background extraction may finish after another tab opened a new file.
 return transaction(['current','pages'],'readwrite',get=>{
   const req=get('current').get('book')
   req.onsuccess=()=>{if(req.result?.id===id)get('pages').put(page,pageKey(id,page.n))}
 })
}
// A small rolling window only for the last, explicitly retained PDF.
// Replacing that book or clearing history deletes these clips as well.
export async function readClips(id){
 const record=await transaction('current','readonly',get=>get('current').get('resumeAudio'))
 return record?.id===id?record.clips:null
}
export function cacheClips(id,clips){
 return transaction('current','readwrite',get=>{
   const target=get('current'),req=target.get('book')
   req.onsuccess=()=>{
     if(req.result?.id!==id)return
     target.put({id,clips},'resumeAudio')
   }
 })
}
export function clearClips(){
 return transaction('current','readwrite',get=>get('current').delete('resumeAudio'))
}
export async function clearBooks(){
 let ok=true
 const isBook=key=>/^(position|edit)\./.test(key)
 for(const key of memory.keys())if(isBook(key))memory.delete(key)
 try{
   for(const key of Object.keys(localStorage)){
     if(key.startsWith(prefix)&&isBook(key.slice(prefix.length)))localStorage.removeItem(key)
   }
 }catch{ok=false}
 try{await remember(null)}catch{ok=false}
 return ok
}
