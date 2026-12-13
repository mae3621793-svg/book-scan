const pages = []
const share = document.querySelector('#share')

const main = document.querySelector('main')
const note = document.querySelector('#note')
const save = document.querySelector('#save')
const statusText = document.querySelector('#status')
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
  document.querySelector('#count').textContent='ページ一覧　'+pages.length
  note.textContent=pages.length?'画面を閉じる前にPDFを保存してください。':'追加したページがここに表示されます。'
  pages.forEach((page,i)=>{
    const row=document.createElement('article')
    const img=new Image()
    img.src=page.url
    img.style.transform='rotate('+page.angle+'deg)'
    row.append(i+1+'',img)
    function action(text,name,fn,disabled=false){
      const button=document.createElement('button')
      button.textContent=text
      button.setAttribute('aria-label',name)
      button.disabled=disabled
      button.onclick=()=>{fn();render()}
      row.append(button)
    }
    action('↻','右回転',()=>page.angle=(page.angle+90)%360)
    function move(j){pages.splice(j,0,...pages.splice(i,1))}
    action('↑','前へ',()=>move(i-1),i===0)
    action('↓','後ろへ',()=>move(i+1),i===pages.length-1)
    action('削除','削除',()=>{
      if(confirm((i+1)+'ページ目を削除しますか？')){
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
  for(const input of document.querySelectorAll('input'))input.disabled=value
  save.disabled=value||!pages.length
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
    pages.push({blob,url:URL.createObjectURL(blob),angle:0})
  }finally{
    URL.revokeObjectURL(img.src)
    canvas.width=canvas.height=0
  }
}
for(const input of document.querySelectorAll('input'))input.onchange=async()=>{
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
  document.querySelector('#filename').textContent=file.name+' · '+pages.length+'ページ'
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
save.onclick=async()=>{
  busy(true)
  note.textContent='PDFを作成中…'
  try{
    const pdf=await PDFLib.PDFDocument.create()
    for(const {blob,angle} of pages){
      const img=await pdf.embedJpg(await blob.arrayBuffer())
      const {width,height}=img.scale(842/Math.max(img.width,img.height))
      const page=pdf.addPage([width,height])
      page.drawImage(img,{x:0,y:0,width,height})
      page.setRotation(PDFLib.degrees(angle))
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
