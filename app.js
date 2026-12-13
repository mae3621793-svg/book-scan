const pages = []
const share = document.querySelector('#share')
share.hidden = !navigator.canShare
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
  share.disabled=save.disabled=!pages.length
}
render()
function busy(value){
  document.body.classList.toggle('busy',value)
  main.inert=value
  for(const input of document.querySelectorAll('input'))input.disabled=value
  share.disabled=save.disabled=value||!pages.length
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
share.onclick=save.onclick=async(event)=>{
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
    const file=new File([await pdf.save()],'Book-'+Date.now()+'.pdf',{type:'application/pdf'})
    if(event.target===share && navigator.canShare?.({files:[file]}) && navigator.userActivation?.isActive){
      await navigator.share({files:[file]})
    }else{
      const a=document.createElement('a')
      a.href=URL.createObjectURL(file)
      a.download=file.name
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(()=>URL.revokeObjectURL(a.href),120000)
    }
    note.textContent='保存先でPDFをご確認ください。'
  }catch(e){note.textContent=e.name==='AbortError'?'保存をキャンセルしました。':'PDFを保存できませんでした。もう一度お試しください。'}
  finally{busy(false)}
}

