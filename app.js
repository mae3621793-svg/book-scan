const pages = []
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
const pageCount=()=>pages.reduce((total,page)=>total+(splitting(page)?2:1),0)
order.onchange=()=>render()
async function prepare(){
  try {
    await navigator.serviceWorker.register('./sw.js')
    await navigator.serviceWorker.ready
    statusText.textContent='● オフライン対応済み'
  } catch { statusText.textContent='オフライン準備失敗' }
}
prepare()
function render(){
  main.replaceChildren()
  document.querySelector('#count').textContent='写真 '+pages.length+'枚　→　PDF '+pageCount()+'ページ'
  document.querySelector('#formatHint').textContent='一覧の判定をタップすると、紙面の枠と仕上がりを確認できます。'
  note.textContent=pages.length?'画面を閉じる前にPDFを保存してください。':'追加したページがここに表示されます。'
  pages.forEach((page,i)=>{
    const row=document.createElement('article')
    const img=new Image()
    img.src=page.url
    img.style.transform='rotate('+page.angle+'deg) scale('+(page.angle%180 ? .74 : 1)+')'
    img.alt=(i+1)+'枚目'
    const thumb=document.createElement('button')
    thumb.className='thumb'
    thumb.disabled=false
    const caption=document.createElement('span')
    caption.textContent=splitting(page)?'分割位置':'分割なし'
    thumb.append(img,caption)
    thumb.onclick=()=>editCut(page,img)
    row.append(i+1+'',thumb)
    function action(text,name,fn,disabled=false){
      const button=document.createElement('button')
      button.textContent=text
      button.setAttribute('aria-label',name)
      button.disabled=disabled
      button.onclick=()=>{fn();render()}
      row.append(button)
    }
    action('↻','右回転',()=>turn(page,img))
    function move(j){pages.splice(j,0,...pages.splice(i,1))}
    action('↑','前へ',()=>move(i-1),i===0)
    action('↓','後ろへ',()=>move(i+1),i===pages.length-1)
    action('削除','削除',()=>{
      if(confirm((i+1)+'枚目の写真を削除しますか？')){
        URL.revokeObjectURL(page.url)
        pages.splice(i,1)
      }
    })
    const kind=document.createElement('button')
    kind.className='kind'
    kind.textContent=summary(page)
    kind.onclick=thumb.onclick
    row.append(kind)
    main.append(row)
  })
  save.disabled=!pages.length
}
render()
function busy(value){
  document.body.classList.toggle('busy',value)
  main.inert=value
  for(const input of sources)input.disabled=value
  order.disabled=mode.disabled=value
  ocr.disabled=value||['color','original'].includes(mode.value)
  document.querySelector('#auto').disabled=value
  save.disabled=value||!pages.length
}
function appendPhoto(blob,image,frame=null,fromPDF=false){
  if(!blob)throw Error('画像の作成に失敗しました')
  const state=Scan.initial(image,frame)
  if(fromPDF&&image.width<=image.height)state.split=false
  pages.push({blob,url:URL.createObjectURL(blob),angle:0,...state})
}
const sides=page=>splitting(page)?(order.value==='rtl'?[1,0]:[0,1]):[2]
const sideName=['左','右','全体']
function effective(page,side){
  return mode.value==='auto'?Scan.type(page,side):mode.value
}
function summary(page){
  return sides(page).map(i=>sideName[i]+' '+(mode.value==='original'?'元の写真':Scan.label(effective(page,i)))).join(' ／ ')+'　›'
}
function turn(page,img){
 if(!img.naturalWidth)return
 const angle=page.angle=(page.angle+90)%360
 page.orientations??={}
 page.orientations[(angle+270)%360]={mesh:page.mesh,cut:page.cut,stats:page.stats,choices:page.choices}
 const old=page.orientations[angle],opposite=page.orientations[(angle+180)%360]
 if(old)Object.assign(page,old)
 else if(opposite){
  const swap=a=>[a[1],a[0],a[2]]
  Object.assign(page,{mesh:opposite.mesh.slice().reverse().map(row=>row.slice().reverse().map(([x,y])=>[1-x,1-y])),
    cut:1-opposite.cut,stats:swap(opposite.stats),choices:swap(opposite.choices)})
 }else{
  const {mesh,cut,stats,choices}=Scan.initial(img,null,angle)
  Object.assign(page,{mesh,cut,stats,choices})
 }
}
async function editCut(page,img){
  try{await img.decode()}catch{return}
  if(!img.isConnected||editor.open||document.body.classList.contains('busy'))return
  const base=Scan.sample(img,page.angle,1120),input=Scan.pixels(base)
  const w=photo.width=base.width,h=photo.height=base.height,ctx=photo.getContext('2d')
  const types=document.querySelector('#types'),results=document.querySelector('#editResults')
  const warning=document.querySelector('#frameNote'),apply=document.querySelector('#apply')
  const state={...page,mesh:page.mesh.map(row=>row.map(p=>p.slice())),choices:page.choices.slice()}
  divide.checked=page.split
  divide.disabled=order.value==='whole'
  cut.value=String(page.cut*100)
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
    types.replaceChildren();results.replaceChildren()
    apply.disabled=false
    warning.textContent=''
    if(mode.value==='original'){warning.textContent='「補正なし」では分割位置だけを調整できます。';return}
    try{
      state.stats=Scan.analyze(base,state.mesh)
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
        const out=Scan.flatten(input,state.mesh,i,650)
        if(effective(state,i)==='text')Scan.enhance(out)
        results.append(out)
      }
      warning.textContent=mode.value==='auto'?'仕上がり（保存順）':'一括設定を優先しています。個別変更には「自動」を選んでください。'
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
  document.querySelector('#resetFrame').onclick=()=>{state.mesh=Scan.rectangle();state.cut=.5;cut.value='50';refresh()}
  document.querySelector('#back').onclick=()=>editor.close()
  apply.onclick=()=>{
    refresh()
    if(apply.disabled)return
    Object.assign(page,state)
    if(page.orientations)delete page.orientations[(page.angle+180)%360]
    editor.close();render()
  }
  editor.onclose=()=>{
    base.width=base.height=photo.width=photo.height=0
    results.replaceChildren();types.replaceChildren()
    photo.onpointerdown=photo.onpointermove=photo.onpointerup=photo.onlostpointercapture=photo.onpointercancel=null
    divide.onchange=cut.oninput=cut.onchange=apply.onclick=document.querySelector('#resetFrame').onclick=null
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
    appendPhoto(await jpeg(c),c,null,true)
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
// Draw the original JPEG on two separate page rectangles. Off-page pixels are
// clipped by each PDF page, avoiding another JPEG encode or a second copy.
function exportPhoto(pdf,img,page){
  const {width,height}=img.scale(842/Math.max(img.width,img.height))
  const vertical=page.angle%180===0
  const parts=splitting(page)?[[0,page.cut],[page.cut,1]]:[[0,1]]
  if(order.value==='rtl')parts.reverse()
  for(const [start,end] of parts){
    // PDF coordinates start at the bottom left before page rotation.
    const offset=page.angle>=180?1-end:start
    const size=end-start
    const sheet=pdf.addPage(vertical?[width*size,height]:[width,height*size])
    sheet.drawImage(img,{x:vertical?-width*offset:0,y:vertical?0:-height*offset,width,height})
    sheet.setRotation(PDFLib.degrees(page.angle))
  }
}
let report=''
async function writePhoto(pdf,page,reader,status){
 const parts=sides(page)
 if(mode.value==='original'){
  exportPhoto(pdf,await pdf.embedJpg(await page.blob.arrayBuffer()),page)
  return
 }
 const img=new Image()
 img.src=page.url
 await img.decode()
 const source=Scan.sample(img,page.angle)
 const input=Scan.pixels(source)
 source.width=source.height=0
 for(const side of parts){
  const text=effective(page,side)==='text'
  const c=Scan.flatten(input,page.mesh,side)
  try{
   if(text)Scan.enhance(c)
   const blob=await jpeg(c)
   const data=await pdf.embedJpg(await blob.arrayBuffer())
   // Keep the original orientation metadata, including quarter turns.
   const angle=page.angle,ratio=842/Math.max(c.width,c.height)
   const w=c.width*ratio,h=c.height*ratio
   const sheet=pdf.addPage(angle%180?[h,w]:[w,h])
   const pos=[[0,0],[h,0],[w,h],[0,w]][angle/90]
   sheet.setRotation(PDFLib.degrees(angle))
   sheet.drawImage(data,{x:pos[0],y:pos[1],width:w,height:h,rotate:PDFLib.degrees(angle)})
   if(text&&ocr.checked){
    note.textContent='文字を認識中… '+pdf.getPageCount()+' / '+pageCount()
    const ok=await reader.add(pdf,sheet,c,page.stats[side].vertical,{x:pos[0],y:pos[1],width:w,height:h,rotate:PDFLib.degrees(angle)})
    if(ok)status.read++
    else status.missed++
   }
  }finally{c.width=c.height=0}
 }
}


save.onclick=async()=>{
  busy(true)
  note.textContent='PDFを作成中…'
  try{
    const pdf=await PDFLib.PDFDocument.create()
    const reader=Scan.reader(),status={read:0,missed:0}
    try{
      for(const page of pages){
        note.textContent='PDFを作成中… '+(pdf.getPageCount()+1)+' / '+pageCount()
        await writePhoto(pdf,page,reader,status)
      }
    }finally{await reader.close()}
    report=(status.read?'検索用の文字を追加　'+status.read+'ページ。':'')+(status.missed?'認識できなかった'+status.missed+'ページは画像で保存します。':'')
    const now=new Date()
    const stamp=[now.getFullYear(),now.getMonth()+1,now.getDate(),now.getHours(),now.getMinutes(),now.getSeconds()].map(n=>String(n).padStart(2,'0')).join('')
    file=new File([await pdf.save()],'Book-'+stamp.slice(0,8)+'-'+stamp.slice(8)+'.pdf',{type:'application/pdf'})
    note.textContent='保存先でPDFを確認するまで、この画面を閉じないでください。'
    showOptions()
  }catch{
    note.textContent='PDFを作成できませんでした。もう一度お試しください。'
  }finally{busy(false)}
}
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

