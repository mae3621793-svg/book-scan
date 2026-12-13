const pages = []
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
  document.querySelector('#formatHint').textContent=order.value==='whole'?
    '写真1枚をPDFの1ページにします。':'写真をタップすると、分割位置を調整できます。'
  note.textContent=pages.length?'画面を閉じる前にPDFを保存してください。':'追加したページがここに表示されます。'
  pages.forEach((page,i)=>{
    const row=document.createElement('article')
    const img=new Image()
    img.src=page.url
    img.style.transform='rotate('+page.angle+'deg) scale('+(page.angle%180 ? .74 : 1)+')'
    img.alt=(i+1)+'枚目'
    const thumb=document.createElement('button')
    thumb.className='thumb'
    thumb.disabled=order.value==='whole'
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
    action('↻','右回転',()=>{
      page.angle=(page.angle+90)%360
      // The cut is measured from the left of the displayed image.
      page.cut=page.cuts[page.angle%180]??.5
      if(page.angle>=180)page.cut=1-page.cut
    })
    function move(j){pages.splice(j,0,...pages.splice(i,1))}
    action('↑','前へ',()=>move(i-1),i===0)
    action('↓','後ろへ',()=>move(i+1),i===pages.length-1)
    action('削除','削除',()=>{
      if(confirm((i+1)+'枚目の写真を削除しますか？')){
        URL.revokeObjectURL(page.url)
        pages.splice(i,1)
      }
    })
    main.append(row)
  })
  save.disabled=!pages.length
}
render()
function busy(value){
  document.body.classList.toggle('busy',value)
  main.inert=value
  for(const input of sources)input.disabled=value
  order.disabled=value
  document.querySelector('#auto').disabled=value
  save.disabled=value||!pages.length
}
function appendPhoto(blob,split,position=.5){
  pages.push({blob,url:URL.createObjectURL(blob),angle:0,split,cut:position,cuts:{0:position}})
}

async function editCut(page,img){
  try{await img.decode()}catch{return}
  if(!img.isConnected||editor.open||document.body.classList.contains('busy'))return
  const scale=Math.min(1,1400/Math.max(img.naturalWidth,img.naturalHeight))
  const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale)
  photo.width=page.angle%180?h:w
  photo.height=page.angle%180?w:h
  const ctx=photo.getContext('2d')
  divide.checked=page.split
  cut.value=String(page.cut*100)
  function refresh(){
    ctx.save()
    ctx.translate(photo.width/2,photo.height/2)
    ctx.rotate(page.angle*Math.PI/180)
    ctx.drawImage(img,-w/2,-h/2,w,h)
    ctx.restore()
    document.querySelector('#fine').hidden=!divide.checked
    if(divide.checked){
      const x=photo.width*Number(cut.value)/100
      const line=Math.max(1,photo.width/240)
      ctx.fillStyle='#124840'
      ctx.fillRect(x-line,0,2*line,photo.height)
      ctx.fillStyle='#ffca71'
      ctx.fillRect(x-line/2,0,line,photo.height)
    }
  }
  divide.onchange=cut.oninput=refresh
  document.querySelector('#back').onclick=()=>editor.close()
  document.querySelector('#apply').onclick=()=>{
    page.split=divide.checked
    page.cut=Number(cut.value)/100
    page.cuts[page.angle%180]=page.angle>=180?1-page.cut:page.cut
    editor.close()
    render()
  }
  editor.onclose=()=>{
    photo.width=photo.height=0
    divide.onchange=cut.oninput=document.querySelector('#apply').onclick=null
  }
  refresh()
  editor.showModal()
}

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
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9))
    // Imported single pages stay intact unless a gutter is detected or the
    // user enables splitting in the preview.
    const factor=256/Math.max(canvas.width,canvas.height)
    const w=canvas.width=Math.max(1,Math.round(canvas.width*factor))
    const h=canvas.height=Math.max(1,Math.round(canvas.height*factor))
    ctx.drawImage(img,0,0,w,h)
    const gray=luminance(ctx,w,h)
    const spine=findFold(gray,w,h)
    appendPhoto(blob,Boolean(spine&&(w>h||inspectSpread(gray,w,h).box)),spine?spine.x/w:.5)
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
    try{await add(file)}catch{errors++}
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
  result.textContent=''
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
save.onclick=async()=>{
  busy(true)
  note.textContent='PDFを作成中…'
  try{
    const pdf=await PDFLib.PDFDocument.create()
    for(const page of pages){
      const img=await pdf.embedJpg(await page.blob.arrayBuffer())
      exportPhoto(pdf,img,page)
    }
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

