const pages = []
const recovery=document.querySelector('#recovery'),rescue=document.querySelector('#rescue')
const mode=document.getElementById('styleMode'),ocr=document.getElementById('ocr')
mode.onchange=()=>{ocr.disabled=['original','color'].includes(mode.value);render()}
const share = document.querySelector('#share')

const main = document.querySelector('main')
const note = document.querySelector('#note')
const save = document.querySelector('#save')
const statusText = document.querySelector('#status')
const order=document.querySelector('#order')
const editor=document.querySelector('#editor')
const divide=document.querySelector('#divide')
const cut=document.querySelector('#cut')
const photo=document.querySelector('#splitPhoto')
const sources=document.querySelectorAll('input[type=file]')
const splitting=page=>order.value!=='whole'&&page.split
const sides=page=>splitting(page)?(order.value==='rtl'?[1,0]:[0,1]):[2]
const selectedSides=page=>sides(page).filter(side=>page.selected[side])
const pageCount=()=>pages.reduce((n,p)=>n+selectedSides(p).length,0)
order.onchange=()=>render()
async function prepare(){
  try {
    await navigator.serviceWorker.register('./sw.js')
    await navigator.serviceWorker.ready
    statusText.textContent='● オフライン対応済み'
  } catch { statusText.textContent='オフライン準備失敗' }
}
prepare()
const all=document.getElementById('allPages')
const pager=document.getElementById('pager')
const prev=document.getElementById('prevGrid'),next=document.getElementById('nextGrid')
const detail=document.getElementById('detail')
const tilt=document.getElementById('tilt')
const perGrid=20
let grid=0,entries=[],generation=0
function updateCount(){
 const count=pageCount()
 all.checked=count>0&&count===entries.length
 all.indeterminate=count>0&&count<entries.length
 document.getElementById('count').textContent='全'+entries.length+'ページ　選択 '+count
 save.disabled=!count||document.body.classList.contains('busy')
 rescue.disabled=save.disabled
 save.textContent=count?'選択した'+count+'ページをPDFに保存':'保存するページを選択'
}
function selectEntry(page,side,checked){
 page.selected[side]=checked
 if(side===2)page.selected[0]=page.selected[1]=checked
 else page.selected[2]=page.selected[0]||page.selected[1]
}
all.onchange=()=>{
 const checked=all.checked
 for(const page of pages)page.selected.fill(checked)
 for(const box of main.querySelectorAll('input'))box.checked=checked
 updateCount()
}
prev.onclick=()=>{grid--;render()}
next.onclick=()=>{grid++;render()}
function previewCanvas(input,page,side,size,angle=page.tilt[side]){
 const raw=mode.value==='original'
 const mesh=raw?Scan.rectangle(page.cut):page.mesh
 const out=Scan.flatten(input,mesh,side,size,raw?null:page.stats[side])
 if(effective(page,side)==='text')Scan.enhance(out)
 return raw?out:adjustAngle(out,angle)
}
// Use only the camera's existing measurements for the contact sheet.
// Preparing a full correction is reserved for an explicit preview or export.
function quickPreview(image,cut,side,{box,w,h}){
 const crop=mode.value==='original'?null:box
 const left=side===1?cut:crop?Math.max(0,(crop.l-2)/w):0
 const right=side===0?cut:crop?Math.min(1,(crop.r+2)/w):1
 const top=crop?Math.max(0,(crop.t-2)/h):0,bottom=crop?Math.min(1,(crop.b+2)/h):1
 const width=(right-left)*image.width,height=(bottom-top)*image.height
 const scale=Math.min(1,220/Math.max(width,height))
 const out=document.createElement('canvas')
 out.width=Math.max(1,Math.round(width*scale));out.height=Math.max(1,Math.round(height*scale))
 out.getContext('2d').drawImage(image,left*image.width,top*image.height,width,height,0,0,out.width,out.height)
 return out
}
function adjustAngle(source,degrees){
 if(!degrees)return source
 const rad=degrees*Math.PI/180,s=Math.abs(Math.sin(rad)),c=Math.abs(Math.cos(rad))
 const out=document.createElement('canvas')
 out.width=Math.ceil(source.width*c+source.height*s)
 out.height=Math.ceil(source.height*c+source.width*s)
 const ctx=out.getContext('2d')
 ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height)
 ctx.translate(out.width/2,out.height/2);ctx.rotate(rad)
 ctx.drawImage(source,-source.width/2,-source.height/2)
 source.width=source.height=0
 return out
}
async function thumbnails(items,token){
 let last,input,live
 for(const {page,side,img} of items){
  if(token!==generation)return
  try{
   if(last!==page){
    live=page.pending?.live
    input=live?await loadPhoto(page,true):await photoPixels(page,true)
    if(token!==generation)return
    last=page
   }
   const c=live?quickPreview(input,page.cut,side,live):previewCanvas(input,page,side,220)
   img.src=c.toDataURL('image/jpeg',.84)
   c.width=c.height=0
  }catch{img.alt='確認する'}
 }
}
function render(){
 recovery.hidden=true
 main.replaceChildren()
 entries=pages.flatMap(page=>sides(page).map(side=>({page,side})))
 grid=Math.min(Math.max(grid,0),Math.max(0,Math.ceil(entries.length/perGrid)-1))
 const start=grid*perGrid
 const visible=entries.slice(start,start+perGrid)
 document.getElementById('selection').hidden=!entries.length
 document.getElementById('formatHint').textContent=pages.some(page=>page.pending)&&mode.value!=='original'?
   '撮影直後は補正前の写真を表示します。画像をタップすると仕上がりを確認できます。保存時は選んだページを番号順に補正します。':
   '画像をタップして確認・調整できます。チェックしたページを番号順に保存します。'
 pager.hidden=entries.length<=perGrid
 prev.disabled=grid===0
 next.disabled=start+perGrid>=entries.length
 document.getElementById('range').textContent=(start+1)+'〜'+(start+visible.length)+' / '+entries.length
 note.textContent=pages.length?'画面を閉じる前にPDFを保存してください。':'追加したページがここに表示されます。'
 const tasks=[]
 visible.forEach(({page,side},offset)=>{
  const num=start+offset+1
  const tile=document.createElement('article'),button=document.createElement('button'),img=new Image()
  button.className='thumb';button.setAttribute('aria-label',num+'ページ目を確認')
  img.alt=num+'ページ目'
  button.append(img)
  button.onclick=()=>openDetail(page,side,num)
  const label=document.createElement('label'),box=document.createElement('input')
  box.type='checkbox';box.checked=page.selected[side]
  box.setAttribute('aria-label',num+'ページ目を保存')
  box.onchange=()=>{selectEntry(page,side,box.checked);updateCount()}
  label.append(box,String(num))
  tile.append(button,label);main.append(tile)
  tasks.push({page,side,img})
 })
 updateCount()
 thumbnails(tasks,++generation)
}
async function openDetail(page,side,num){
 if(detail.open||editor.open||document.body.classList.contains('busy'))return
 if(page.pending){
  busy(true)
  note.textContent=num+'ページ目の仕上がりを確認中…'
  try{
   await prepareCapture(page)
   note.textContent='画面を閉じる前にPDFを保存してください。'
  }catch{
   note.textContent='紙面を補正できませんでした。写真は残っています。再度お試しください。'
   return
  }finally{busy(false)}
 }
 const i=pages.indexOf(page)
 const source=new Image()
 source.src=page.thumbnail||page.url
 try{await source.decode()}catch{note.textContent='画像を開けませんでした。';return}
 if(detail.open||editor.open||document.body.classList.contains('busy')||!pages.includes(page))return
 const base=Scan.sample(source,page.angle,1050),input=Scan.pixels(base)
 base.width=base.height=0
 const panel=document.getElementById('singlePreview')
 const sideLabel=side===2?'':sideName[side]+'ページ　'
 document.getElementById('detailTitle').textContent=num+'ページ目　'+sideLabel+(mode.value==='original'?'元画像':Scan.label(effective(page,side)))
 const group=splitting(page)?'見開き':'写真'
 const repaint=()=>{
  const out=previewCanvas(input,page,side,960,Number(tilt.value))
  if(panel.firstChild)panel.firstChild.width=panel.firstChild.height=0
  panel.replaceChildren(out)
  document.getElementById('degrees').textContent=Number(tilt.value).toFixed(1)+'°'
 }
 tilt.value=page.tilt[side]
 document.getElementById('tiltBox').hidden=mode.value==='original'
 tilt.oninput=repaint
 const reset=document.getElementById('level')
 reset.onclick=()=>{tilt.value=0;repaint()}
 const buttons=document.getElementById('photoActions')
 buttons.replaceChildren()
 const commit=()=>{page.tilt[side]=Number(tilt.value);detail.close()}
 function action(title,fn,disabled=false){
  const b=document.createElement('button')
  b.textContent=title;b.disabled=disabled;b.onclick=fn;buttons.append(b)
 }
 action(group+'を調整',()=>{commit();render();editCut(page,source)})
 action(group+'を右回転',()=>{commit();turn(page,source);render()})
 function move(j){
  commit()
  pages.splice(j,0,...pages.splice(i,1))
  grid=Math.floor(pages.slice(0,j).reduce((n,p)=>n+sides(p).length,0)/perGrid)
  render()
 }
 action('前へ',()=>move(i-1),i===0)
 action('後ろへ',()=>move(i+1),i===pages.length-1)
 action('削除',()=>{
  if(!confirm(group+'を削除しますか？'+(splitting(page)?'左右両方が削除されます。片側だけ保存から外す場合はチェックを外してください。':'')))return
  detail.close();pages.splice(i,1);URL.revokeObjectURL(page.url);render()
 })
 const done=document.getElementById('detailDone')
 done.onclick=()=>{commit();render()}
 detail.onclose=()=>{
  if(panel.firstChild)panel.firstChild.width=panel.firstChild.height=0
  panel.replaceChildren();buttons.replaceChildren()
  done.onclick=tilt.oninput=reset.onclick=detail.onclose=null
 }
 repaint();detail.showModal()
}
render()

function busy(value){
  document.body.classList.toggle('busy',value)
  main.inert=pager.inert=value
  all.disabled=value
  if(rescue)rescue.disabled=value
  for(const input of sources)input.disabled=value
  order.disabled=mode.disabled=value
  ocr.disabled=value||['color','original'].includes(mode.value)
  document.querySelector('#auto').disabled=value
  save.disabled=value||!pageCount()
}
function storePhoto(blob,image,state){
  const page={selected:[true,true,true],tilt:[0,0,0],straighten:true,erase:true,blob,width:image.width,height:image.height,url:URL.createObjectURL(blob),angle:0,...state}
  pages.push(page)
  return page
}
function appendPhoto(blob,image,fromPDF=false){
  if(!blob)throw Error('画像の作成に失敗しました')
  storePhoto(blob,image,Scan.initial(image,null,0,true,{single:fromPDF&&image.width<=image.height}))
}
// Preserve the same 1050px analysis sample that Scan.initial used to
// process immediately. Encode it losslessly after returning the shutter
// controls. The full JPEG is always the source for the PDF itself.
function captureSample(image,pending){
 let c
 try{c=Scan.sample(image,0,1050)}catch{return null}
 // Give Safari a chance to paint the checkmark and play the chime first.
 // The camera does not wait for this task, even when the user taps Done.
 return new Promise(resolve=>setTimeout(()=>{
   // Record just the 256px edge coordinates from the live sample.
   // A decoded PNG can round the resampled edge gradient differently.
   if(pending.live.box){
    try{pending.geometry=Scan.geometry(c,pending.live)}catch{}
   }
   try{c.toBlob(resolve,'image/png')}catch{resolve(null)}
   finally{c.width=c.height=0}
 },36))
}
function storeCapture(blob,image,frame){
  const cut=frame.spine?frame.spine.x/frame.w:.5
  if(order.value==='whole')order.value='rtl'
  const {box,spine,w,h}=frame
  const pending={live:{box,spine,w,h}}
  pending.sample=captureSample(image,pending)
  return storePhoto(blob,image,{
    split:true,cut,mesh:Scan.rectangle(cut),choices:['auto','auto','auto'],
    pending
  })
}
async function loadPhoto(page,reduced){
 const proxy=reduced&&await page.pending?.sample
 const image=new Image()
 if(proxy?.size){
  const url=URL.createObjectURL(proxy)
  try{image.src=url;await image.decode();return image}
  catch{}finally{URL.revokeObjectURL(url)}
 }
 image.src=reduced&&page.thumbnail||page.url
 await image.decode()
 return image
}
async function prepareCapture(page){
 if(!page.pending)return
 const image=await loadPhoto(page,true)
 try{
  const state=Scan.initial(image,page.pending.live,0,true,{geometry:page.pending.geometry})
  Object.assign(page,state)
  delete page.pending
 }finally{image.removeAttribute('src')}
}
const sideName=['左','右','全体']
function effective(page,side){
  return mode.value==='auto'?Scan.type(page,side):mode.value
}
function turn(page,img){
 if(!img.naturalWidth)return
 const angle=page.angle=(page.angle+90)%360
 page.orientations??={}
 page.orientations[(angle+270)%360]={mesh:page.mesh,cut:page.cut,stats:page.stats,choices:page.choices}
 const old=page.orientations[angle],opposite=page.orientations[(angle+180)%360]
 if(old){
  Object.assign(page,old)
  if(old.stale){
   const rotated=Scan.sample(img,angle,1050)
   try{page.stats=Scan.analyze(rotated,page.mesh,page)}finally{rotated.width=rotated.height=0}
  }
 }
 else if(opposite){
  const swap=a=>[a[1],a[0],a[2]]
  Object.assign(page,{mesh:opposite.mesh.slice().reverse().map(row=>row.slice().reverse().map(([x,y])=>[1-x,1-y])),
    cut:1-opposite.cut,stats:swap(opposite.stats),choices:swap(opposite.choices)})
  const rotated=Scan.sample(img,angle,1050)
  try{page.stats=Scan.analyze(rotated,page.mesh,page)}finally{rotated.width=rotated.height=0}
 }else{
  const {mesh,cut,stats,choices}=Scan.initial(img,null,angle,false,page)
  Object.assign(page,{mesh,cut,stats,choices})
 }
}
async function editCut(page,img){
  try{await img.decode()}catch{return}
  if(!pages.includes(page)||editor.open||document.body.classList.contains('busy'))return
  const base=Scan.sample(img,page.angle,1120),input=Scan.pixels(base)
  const w=photo.width=base.width,h=photo.height=base.height,ctx=photo.getContext('2d')
  const types=document.querySelector('#types'),results=document.querySelector('#editResults')
  const warning=document.querySelector('#frameNote'),apply=document.querySelector('#apply')
  const state={...page,mesh:page.mesh.map(row=>row.map(p=>p.slice())),choices:page.choices.slice()}
  const straighten=document.querySelector('#straighten'),erase=document.querySelector('#erase')
  if(straighten&&erase){
   document.querySelector('#cleanup').hidden=mode.value==='original'
   straighten.checked=page.straighten
   erase.checked=page.erase
   straighten.onchange=()=>{state.straighten=straighten.checked;refresh()}
   erase.onchange=()=>{state.erase=erase.checked;refresh()}
  }
  divide.checked=page.split
  divide.disabled=order.value==='whole'
  cut.value=String(page.cut*100)
  // Reuse the exact same measurements for preview, classification and export.
  const signature=()=>JSON.stringify([state.mesh,state.split,state.straighten,state.erase])
  let analyzed=signature()
  function measure(){
    const key=signature()
    if(key===analyzed)return
    state.stats=Scan.analyze(base,state.mesh,state)
    analyzed=key
  }
  let drag=null
  function draw(){
    ctx.drawImage(base,0,0)
    document.querySelector('#fine').hidden=!splitting(state)
    if(mode.value==='original'){
      if(splitting(state)){
        ctx.fillStyle='#ffca71'
        ctx.fillRect(w*state.cut-2,0,4,h)
      }
      return
    }
    ctx.lineWidth=Math.max(w,h)/240
    for(const i of sides(state)){
      const at=Scan.map(state.mesh,i)
      ctx.strokeStyle='#21d3bb'
      for(let j=0;j<=2;j++)for(let d=0;d<2;d++){
        ctx.beginPath()
        for(let k=0;k<=40;k++){
          const [x,y]=d?at(j/2,k/40):at(k/40,j/2)
          ctx.lineTo(x*w,y*h)
        }
        ctx.stroke()
      }
    }
    for(const row of state.mesh)for(const [j,[x,y]] of row.entries()){
      if(!splitting(state)&&j%2)continue
      ctx.beginPath();ctx.arc(x*w,y*h,Math.max(w,h)*.015,0,2*Math.PI)
      ctx.fillStyle='#ffca71';ctx.fill();ctx.strokeStyle='#124840';ctx.stroke()
    }
  }
  function refresh(){
    draw()
    for(const c of results.querySelectorAll('canvas'))c.width=c.height=0
    types.replaceChildren();results.replaceChildren()
    apply.disabled=false
    warning.textContent=''
    if(mode.value==='original'){warning.textContent='「補正なし」では分割位置だけを調整できます。';return}
    try{
      measure()
      for(const i of sides(state)){
        const label=document.createElement('label'),select=document.createElement('select')
        label.append(sideName[i]+'ページ',select)
        select.add(new Option('自動（'+Scan.label(state.stats[i].type)+'）','auto'))
        select.add(new Option('文字補正','text'))
        select.add(new Option('図・写真（カラー）','color'))
        select.value=state.choices[i]
        select.disabled=mode.value!=='auto'
        select.onchange=()=>{state.choices[i]=select.value;refresh()}
        types.append(label)
        const out=Scan.flatten(input,state.mesh,i,650,state.stats[i])
        if(effective(state,i)==='text')Scan.enhance(out)
        results.append(out)
      }
      const removed=sides(state).filter(i=>state.stats[i].paper?.ranges?.length).map(i=>sideName[i])
      warning.textContent=removed.length?'指消しの範囲を確認してください（'+removed.join('・')+'）。':mode.value==='auto'?'仕上がり（保存順）':'一括設定を優先しています。個別変更には「自動」を選んでください。'
    }catch{warning.textContent='枠が重なっています。位置を調整するか、枠を戻してください。';apply.disabled=true}
  }
  function pointer(e){
   const r=photo.getBoundingClientRect()
   return [Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))]
  }
  photo.onpointerdown=e=>{
   if(drag||mode.value==='original')return
   const [x,y]=pointer(e),r=photo.getBoundingClientRect()
   let best=Math.max(26,r.width*.04)
   for(const row of state.mesh)for(const [j,p] of row.entries()){
    if(!splitting(state)&&j%2)continue
    const d=Math.hypot((p[0]-x)*r.width,(p[1]-y)*r.height)
    if(d<best){best=d;drag=p}
   }
   if(drag)photo.setPointerCapture(e.pointerId)
  }
  photo.onpointermove=e=>{
   if(!drag)return
   ;[drag[0],drag[1]]=pointer(e)
   if(drag===state.mesh[1][2]){state.cut=drag[0];cut.value=String(state.cut*100)}
   draw()
  }
  photo.onpointerup=photo.onlostpointercapture=photo.onpointercancel=()=>{if(drag){drag=null;refresh()}}
  divide.onchange=()=>{state.split=divide.checked;refresh()}
  cut.oninput=()=>{
   const target=Number(cut.value)/100,delta=target-state.cut
   for(const row of state.mesh)for(const j of [1,2,3])row[j][0]+=delta*(j===2?1:.5)
   state.cut=target;draw()
  }
  cut.onchange=refresh
  document.querySelector('#resetFrame').onclick=()=>{state.mesh=Scan.rectangle();state.cut=.5;if(straighten)state.straighten=straighten.checked=false;cut.value='50';refresh()}
  document.querySelector('#back').onclick=()=>editor.close()
  apply.onclick=()=>{
    if(apply.disabled)return
    try{measure()}catch{
      if(mode.value!=='original'){refresh();return}
      // A cut in original mode may cross a previously edited page frame.
      state.mesh=Scan.rectangle(state.cut)
      try{measure()}catch{warning.textContent='分割位置を変更できませんでした。';return}
    }
    if(state.split!==page.split)state.selected.fill(state.selected[2])
    Object.assign(page,state)
    if(page.orientations){
      delete page.orientations[(page.angle+180)%360]
      for(const other of Object.values(page.orientations))other.stale=true
    }
    editor.close();render()
  }
  editor.onclose=()=>{
    base.width=base.height=photo.width=photo.height=0
    for(const c of results.querySelectorAll('canvas'))c.width=c.height=0
    results.replaceChildren();types.replaceChildren()
    photo.onpointerdown=photo.onpointermove=photo.onpointerup=photo.onlostpointercapture=photo.onpointercancel=null
    divide.onchange=cut.oninput=cut.onchange=apply.onclick=document.querySelector('#resetFrame').onclick=null
    if(straighten&&erase)straighten.onchange=erase.onchange=null
    editor.onclose=null
  }
  refresh();editor.showModal()
}

async function importPDF(file){
 const lib=await import('./pdf-reader.js')
 lib.GlobalWorkerOptions.workerSrc=new URL('pdf-worker.js',location.href).href
 const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useWasm:false,useWorkerFetch:false})
 let failures=0
 try{
  const doc=await task.promise
  for(let i=1;i<=doc.numPages;i++){
   note.textContent='PDFを読み込み中　'+i+' / '+doc.numPages
   const c=document.createElement('canvas')
   let page
   try{
    page=await doc.getPage(i)
    const rect=page.getViewport({scale:1})
    const viewport=page.getViewport({scale:2400/Math.max(rect.width,rect.height)})
    c.width=Math.ceil(viewport.width);c.height=Math.ceil(viewport.height)
    await page.render({canvasContext:c.getContext('2d'),viewport}).promise
    appendPhoto(await jpeg(c),c,true)
   }catch{failures++}finally{page?.cleanup();c.width=c.height=0}
  }
 }finally{await task.destroy()}
 return failures
}
const jpeg=c=>new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.94))

async function add(file){
  const img=new Image()
  img.src=URL.createObjectURL(file)
  const canvas=document.createElement('canvas')
  try{
    await img.decode()
    const scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight))
    canvas.width=Math.round(img.naturalWidth*scale)
    canvas.height=Math.round(img.naturalHeight*scale)
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    appendPhoto(await jpeg(canvas),canvas)
  }finally{
    URL.revokeObjectURL(img.src)
    canvas.width=canvas.height=0
  }
}
for(const input of sources)input.onchange=async()=>{
  const files=Array.from(input.files)
  input.value=''
  busy(true)
  let errors=0
  for(const file of files){
    note.textContent='読み込み中…'
    try{if(input.id==='pdfInput')errors+=await importPDF(file);else await add(file)}catch{errors++}
  }
  grid=Math.floor(Math.max(0,pages.reduce((n,p)=>n+sides(p).length,0)-1)/perGrid)
  render()
  busy(false)
  if(errors)note.textContent=errors+'枚を読み込めませんでした。'
}
const panel=document.querySelector('#export')
const choose=document.querySelector('#choose')
const download=document.querySelector('#download')
const guide=document.querySelector('#guide')
const result=document.querySelector('#result')
const picker=typeof window.showSaveFilePicker==='function'
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||
  (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
let file
function showOptions(){
  let canShare=false
  try{
    canShare=!!navigator.share && (!navigator.canShare || navigator.canShare({files:[file]}))
  }catch{}
  document.querySelector('#filename').textContent=file.name+' · '+pageCount()+'ページ'
  document.querySelector('#local').hidden=!ios
  choose.hidden=!picker&&!canShare
  share.hidden=!picker||!canShare
  choose.textContent=picker?'保存先を選ぶ':ios?'保存先を選ぶ（共有）':'共有して保存'
  if(picker) guide.textContent='保存先のフォルダとファイル名を指定できます。'
  else if(ios && canShare) guide.textContent='「保存先を選ぶ（共有）」を押し、共有メニューで「“ファイル”に保存」を選択。フォルダを選んで「保存」を押します。'
  else if(ios) guide.textContent='この環境では直接共有できません。ダウンロード後、PDFを開いて共有メニューの「“ファイル”に保存」から保存先を選んでください。'
  else guide.textContent=canShare?'共有メニューで保存先のアプリを選んでください。':'保存先はブラウザのダウンロード設定に従います。'
  result.textContent=report
  panel.showModal()
}
// Low-memory export. All inputs are RGB JPEGs produced by the app's canvases.
// Share the JPEG only if both leaves are selected. A single selected
// leaf must not embed the hidden half in the PDF image stream.
async function originalPDF(){
 const chunks=[],offsets=[0],kids=[]
 let length=0
 // All strings here are ASCII. PDF xref entries are byte offsets.
 function push(part){chunks.push(part);length+=typeof part==='string'?part.length:part.size}
 function begin(id){offsets[id]=length;push(id+' 0 obj\n')}
 push('%PDF-1.4\n')
 begin(1)
 push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
 let id=3
 for(const page of pages){
  if(!selectedSides(page).length)continue
  let {blob,width,height,angle}=page
  let chosen=selectedSides(page)
  if(chosen.length===1&&chosen[0]!==2){
   const image=new Image(),c=document.createElement('canvas')
   try{
    image.src=page.url
    await image.decode()
    const vertical=angle%180===0,dim=vertical?width:height
    const reverse=angle>=180
    const split=Math.round(dim*(reverse?1-page.cut:page.cut))
    const first=(chosen[0]===0)!==reverse
    const start=first?0:split,length=first?split:dim-split
    c.width=width=vertical?length:width
    c.height=height=vertical?height:length
    c.getContext('2d').drawImage(image,vertical?start:0,vertical?0:start,width,height,0,0,width,height)
    blob=await jpeg(c)
    chosen=[2]
   }finally{image.removeAttribute('src');c.width=c.height=0}
  }
  if(!blob.size||blob.type!=='image/jpeg'||!width||!height)throw Error('JPEG')
  const image=id++
  begin(image)
  push(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${blob.size} >>\nstream\n`)
  push(blob)
  push('\nendstream\nendobj\n')
  const scale=842/Math.max(width,height),w=width*scale,h=height*scale
  const vertical=angle%180===0
  const cut=page.cut>0&&page.cut<1?page.cut:.5
  for(const side of chosen){
   const start=side===1?cut:0,end=side===0?cut:1
   const offset=angle>=180?1-end:start
   const content=id++,sheet=id++
   const paint=`q ${w} 0 0 ${h} ${vertical?-w*offset:0} ${vertical?0:-h*offset} cm /Img Do Q\n`
   begin(content)
   push(`<< /Length ${paint.length} >>\nstream\n${paint}endstream\nendobj\n`)
   begin(sheet)
   kids.push(sheet+' 0 R')
   const box=vertical?[w*(end-start),h]:[w,h*(end-start)]
   push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${box.join(' ')}] /Rotate ${angle} /Resources << /XObject << /Img ${image} 0 R >> >> /Contents ${content} 0 R >>\nendobj\n`)
  }
 }
 begin(2)
 push(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>\nendobj\n`)
 const xref=length
 push(`xref\n0 ${id}\n0000000000 65535 f \n`)
 for(let i=1;i<id;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n')
 push(`trailer\n<< /Size ${id} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
 return new Blob(chunks,{type:'application/pdf'})
}

let report=''
async function photoPixels(page,reduced){
 let image,source
 try{
  if(!reduced&&typeof createImageBitmap==='function'){
   try{image=await createImageBitmap(page.blob)}catch{}
  }
  if(!image)image=await loadPhoto(page,reduced)
  source=Scan.sample(image,page.angle,reduced?1050:Infinity)
  return Scan.pixels(source)
 }finally{
  if(source)source.width=source.height=0
  if(image?.close)image.close()
  else if(image)image.removeAttribute('src')
 }
}

// Shadows or fingers can cause a page full of text to be saved in
// colour. Keep that JPEG intact and recognise only a separate copy
// when the layout shows a dense body of aligned text.
async function bodyForRecognition(image){
 if(image.width>=image.height)return null
 let copy
 try{
  const {measurePage,createOcrImage}=await import('./reader-layout.js')
  const layout=measurePage(image)
  const {glyphs,count,w,h,col,row,vertical}=layout
  const density=count/(w*h),along=vertical?col:row,across=vertical?row:col
  if(glyphs<200||density<.015||density>.22||along<1.55||along<across*1.25)return null
  copy=Scan.sample(image,0,1900)
  createOcrImage(copy,layout,vertical)
  return {image:copy,vertical}
 }catch{
  if(copy)copy.width=copy.height=0
  return null
 }
}
async function writePhoto(pdf,page,reader,status){
 let input,reduced=false
 for(const side of selectedSides(page)){
  const text=effective(page,side)==='text'
  let c,data
  try{
   // Retry before adding the PDF page so a failed left half cannot duplicate the right.
   for(;;){
    try{
     status.stage='写真の読み込み'
     input??=await photoPixels(page,reduced)
     status.stage='紙面の補正'
     c=Scan.flatten(input,page.mesh,side,Infinity,page.stats[side])
     if(text)Scan.enhance(c)
     c=adjustAngle(c,page.tilt[side])
     status.stage='画像の変換'
     const blob=await jpeg(c)
     if(!blob?.size)throw Error('JPEG')
     data=await pdf.embedJpg(await blob.arrayBuffer())
     break
    }catch(error){
     if(reduced)throw error
     if(c)c.width=c.height=0
     input=null
     reduced=true
     note.textContent=status.index+'枚目を小さくして再試行しています…'
    }
   }
   if(reduced)status.small++
   status.stage='ページの追加'
   const angle=page.angle,ratio=842/Math.max(c.width,c.height)
   const w=c.width*ratio,h=c.height*ratio
   const sheet=pdf.addPage(angle%180?[h,w]:[w,h])
   const pos=[[0,0],[h,0],[w,h],[0,w]][angle/90]
   sheet.setRotation(PDFLib.degrees(angle))
   const options={x:pos[0],y:pos[1],width:w,height:h,rotate:PDFLib.degrees(angle)}
   sheet.drawImage(data,options)
   if(ocr.checked&&(text||mode.value==='auto'&&page.choices[side]==='auto')){
    const source=text?{image:c,vertical:page.stats[side].vertical}:await bodyForRecognition(c)
    if(source){
     status.stage='文字認識'
     note.textContent='文字を認識中… '+pdf.getPageCount()+' / '+pageCount()
     try{
      const ok=await reader.add(pdf,sheet,source.image,source.vertical,options)
      if(ok)status.read++
      else status.missed++
     }finally{if(source.image!==c)source.image.width=source.image.height=0}
    }
   }
  }finally{if(c)c.width=c.height=0}
 }
}

async function correctedPDF(status){
 const pdf=await PDFLib.PDFDocument.create()
 const reader=Scan.reader()
 try{
  for(const [i,page] of pages.entries()){
   if(!selectedSides(page).length)continue
   status.index=i+1
   if(page.pending){
    status.stage='紙面の検出'
    note.textContent='紙面を補正中… '+(pdf.getPageCount()+1)+' / '+pageCount()
    await new Promise(resolve=>setTimeout(resolve,0))
    await prepareCapture(page)
   }
   note.textContent='PDFを作成中… '+(pdf.getPageCount()+1)+' / '+pageCount()
   await writePhoto(pdf,page,reader,status)
  }
 }finally{await reader.close()}
 status.index=0
 status.stage='PDFの書き出し'
 return pdf.save()
}

async function saveBook(original){
 if(!pageCount()||save.disabled)return
 busy(true)
 if(recovery)recovery.hidden=true
 note.textContent='PDFを作成中…'
 const status={index:0,stage:'PDFの準備',read:0,missed:0,small:0}
 try{
  const bytes=original?await originalPDF():await correctedPDF(status)
  report=original?'補正と文字認識を省き、元の写真を使いました。':
    (status.small?status.small+'ページは解像度を下げて保存します。':'')+
    (status.read?'検索用の文字を追加　'+status.read+'ページ。':'')+
    (status.missed?'認識できなかった'+status.missed+'ページは画像で保存します。':'')
  status.stage='ファイルの作成'
  const now=new Date()
  const stamp=[now.getFullYear(),now.getMonth()+1,now.getDate(),now.getHours(),now.getMinutes(),now.getSeconds()].map(n=>String(n).padStart(2,'0')).join('')
  file=new File([bytes],'Book-'+stamp.slice(0,8)+'-'+stamp.slice(8)+'.pdf',{type:'application/pdf'})
  status.stage='保存先の表示'
  note.textContent='保存先でPDFを確認するまで、この画面を閉じないでください。'
  showOptions()
 }catch(error){
  file=null
  const where=(status.index?status.index+'枚目の':'')+status.stage
  note.textContent=where+'で停止しました（'+(error.name||'Error')+'）。'+
   (original?'写真は残っています。画面を閉じずに、ほかのアプリを終了して再度お試しください。':
    '画面を閉じずに、元の写真で保存してください。')
  if(recovery)recovery.hidden=original
  note.scrollIntoView({block:'center'})
 }finally{busy(false)}
}
save.onclick=()=>saveBook(mode.value==='original')
if(rescue)rescue.onclick=()=>saveBook(true)
// Start the system dialog directly from a fresh tap, even after a long PDF build.
choose.onclick=share.onclick=async event=>{
  const usePicker=picker && event.currentTarget===choose
  const current=file
  panel.querySelectorAll('button').forEach(b=>b.disabled=true)
  result.textContent=''
  try{
    if(usePicker){
      const handle=await window.showSaveFilePicker({
        suggestedName:current.name,types:[{description:'PDF',accept:{'application/pdf':['.pdf']}}]
      })
      const writer=await handle.createWritable()
      await writer.write(current)
      await writer.close()
      result.textContent=handle.name+' を保存しました。'
    }else{
      await navigator.share({files:[current]})
      result.textContent='保存先でPDFをご確認ください。見つからない場合は、もう一度保存先を選べます。'
    }
  }catch(e){
    result.textContent=e.name==='AbortError'?'キャンセルしました。もう一度選べます。':'保存先を開けないか、書き込めませんでした。再度お試しください。'
  }finally{
    panel.querySelectorAll('button').forEach(b=>b.disabled=false)
  }
}
download.onclick=()=>{
  const link=document.createElement('a')
  const url=URL.createObjectURL(file)
  link.href=url
  link.download=file.name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),120000)
  result.textContent='ダウンロードを要求しました。保存先はブラウザの設定に従います。'
}
document.querySelector('#close').onclick=()=>panel.close()
panel.oncancel=e=>{if(choose.disabled)e.preventDefault()}
panel.onclose=()=>{file=null}

// Load the optional reader on demand. The original scan and export
// dialog remain mounted, and no file is placed in a URL.
{
 const dialog=document.getElementById('readerPanel')
 const frame=document.getElementById('readerFrame')
 const pending=dialog.querySelector('div')
 let chosen
 function listen(pdf){
   if(document.body.classList.contains('busy')||dialog.open)return
   chosen=pdf
   frame.hidden=true;pending.hidden=false
   dialog.showModal()
   frame.src='./reader.html?embed=1'
 }
 document.getElementById('openReader').onclick=()=>listen(null)
 document.getElementById('listenExport').onclick=()=>listen(file)
 document.getElementById('cancelReader').onclick=()=>dialog.close()
 window.addEventListener('message',event=>{
   if(!dialog.open||event.origin!==location.origin||event.source!==frame.contentWindow)return
   if(event.data?.type==='listen-ready'){
     pending.hidden=true;frame.hidden=false
     if(chosen)frame.contentWindow.postMessage({type:'listen-open',file:chosen},location.origin)
     chosen=null
     frame.focus()
   }else if(event.data?.type==='listen-close')dialog.close()
 })
 dialog.onclose=()=>{
   chosen=null
   frame.removeAttribute('src')
 }
}
