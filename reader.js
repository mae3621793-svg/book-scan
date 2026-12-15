import {PdfBook,identify} from './reader-pdf.js'
import {Narrator} from './reader-voice.js'
import {normalize,splitPhrases} from './reader-text.js'
import {recognitionOptions} from './reader-enhancement.js'
import {settings} from './reader-settings.js'
import * as store from './reader-store.js'

const $=id=>document.getElementById(id)
const embedded=parent!==window&&new URLSearchParams(location.search).has('embed')
const narrator=new Narrator()
const collator=new Intl.Collator('ja',{numeric:true,sensitivity:'base'})
const pathOf=f=>f.webkitRelativePath||f.name
const bounded=(n,lo,hi)=>Math.max(lo,Math.min(hi,Math.trunc(n)||0))
const startAt=(n=1,index=0)=>({n,index,offset:0,seconds:0,done:false})
// Detect a changed phrase after an OCR correction or a dictionary change.
// Only a short key, never a copy of the text, goes into the bookmark.
function fingerprint(text){
 let h=2166136261
 for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),16777619)
 return (h>>>0).toString(36)
}
function notice(text=''){
 $('alert').hidden=!text;$('alert').textContent=text
}
function say(text=''){$('message').textContent=text}
for(const btn of document.querySelectorAll('[data-close]'))btn.onclick=()=>btn.closest('dialog').close()
function ask(title,desc,password=false){
 return new Promise(resolve=>{
   const dialog=$('ask')
   $('question').textContent=title
   $('explain').textContent=desc
   $('pass').value='';$('pass').hidden=!password
   $('accept').textContent=password?'開く':'消去する'
   dialog.returnValue=''
   dialog.onclose=()=>{
     const value=dialog.returnValue==='yes'?(password?$('pass').value:true):null
     $('pass').value='';resolve(value)
   }
   dialog.querySelector('form').onsubmit=e=>{
     if(password&&e.submitter?.value!=='no'){e.preventDefault();dialog.close('yes')}
   }
   $('pass').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();dialog.close('yes')}}
   dialog.showModal()
   if(password)$('pass').focus()
 })
}
let files=[],last,session,page,position=startAt()
let navigation=0,playing=false,preparing=false,prepared='',preparation=0
let failed=false,settingsKey='',held=false
const voice=settings(narrator,()=>pause(true),()=>{
 if(settingsKey!==voice.key()){
   settingsKey=voice.key()
   if(position.seconds)position.seconds=0
 }
 prepared=''
 controls()
},ask)
settingsKey=voice.key()
const recognition=recognitionOptions(()=>pause(true),active=>{
 if(!session||session.book.enhance===active)return
 const book=session.book
 book.enhance=active
 if(!active)book.lines?.close()
 session.pages.clear()
 if(page?.method==='ocr'||page?.method==='skip')go(position.n,{saved:{...position}})
},ask)

// Directory selection gives us a list of files. Do not open or store a
// single PDF in a directory until the reader explicitly selects one.
$('remember').checked=store.read('remember',true)
function showLast(){
 $('last').hidden=!last
 if(!last)return
 const p=store.bookmark(last.id)
 $('lastTitle').textContent=p.done?'読み終えた本':'続きから聴く'
 $('lastName').textContent=last.file.name
 $('lastPlace').textContent=p.done?'もう一度開く':p.n+'ページ目'+(p.index?' ・ '+(p.index+1)+'文目':'')
}
let shelfEpoch=0
async function restore(){
 const epoch=++shelfEpoch
 if(!$('remember').checked)return
 try{
   const item=await store.readLast()
   if(epoch===shelfEpoch&&!session){last=item;showLast()}
 }catch{
   if(epoch===shelfEpoch)notice('このブラウザでは本を保管できません。PDFを選んで開けます。')
 }
}
$('last').onclick=()=>{if(last)open(last.file,last.id)}
$('remember').onchange=async e=>{
 ++shelfEpoch
 const active=e.target.checked
 if(!store.save('remember',active))notice('端末に設定を保存できません。')
 if(!active){
   last=null;showLast()
   try{await store.remember(null)}catch{notice('保存したPDFを消去できませんでした。')}
 }
}
$('clearHistory').onclick=async()=>{
 if(!await ask('読書データを消去しますか？','この端末の前回のPDF、停止位置、修正した本文をすべて消去します。元のPDFと読み方の辞書は残ります。'))return
 ++shelfEpoch
 last=null;showLast();clearList()
 const ok=await store.clearBooks()
 notice(ok?'':'一部のデータを消去できませんでした。')
 if(ok)$('offline').textContent='読書データを消去しました'
}
const folderSupported='webkitdirectory' in $('folder')
if(!folderSupported)$('dirHint').textContent='この環境ではフォルダーの代わりに、複数のPDFをまとめて選べます。'
$('pick').onclick=()=>$('files').click()
$('pickDir').onclick=()=>(folderSupported?$('folder'):$('files')).click()
$('folder').onchange=$('files').onchange=e=>{
 const folder=e.target===$('folder')
 const picked=Array.from(e.target.files||[])
 e.target.value=''
 if(!picked.length)return
 notice()
 files=picked.filter(f=>(/\.pdf$/i.test(f.name)||f.type==='application/pdf')&&!f.name.startsWith('._'))
   .sort((a,b)=>collator.compare(pathOf(a),pathOf(b)))
 clearList(false)
 if(!files.length){notice('選択した場所にPDFがありません。');return}
 if(!folder&&files.length===1){open(files[0]);return}
 $('shelfName').textContent=(folder?(pathOf(files[0]).split('/').slice(0,-1)[0]||'フォルダー'):'選んだPDF')+'（'+files.length+'冊）'
 $('books').hidden=false
 $('search').hidden=files.length<5
 list()
 $('shelfName').focus({preventScroll:true})
 $('books').scrollIntoView({block:'start'})
}
function clearList(reset=true){
 if(reset)files=[]
 $('search').value=''
 $('books').hidden=true
 $('bookList').replaceChildren()
}
$('clearList').onclick=()=>clearList()
$('search').oninput=()=>list()
function list(limit=50){
 const node=$('bookList')
 const search=normalize($('search').value).toLowerCase()
 const visible=files.filter(f=>!search||normalize(pathOf(f)).toLowerCase().includes(search))
 node.replaceChildren()
 if(!visible.length)node.textContent='一致する本がありません。'
 for(const file of visible.slice(0,limit)){
   const button=document.createElement('button')
   button.className='row'
   button.innerHTML='<span class="mark"><svg><use href="#i-file"/></svg></span><span class="grow"><b></b><small></small></span><svg><use href="#i-next"/></svg>'
   button.querySelector('b').textContent=file.name
   const folder=pathOf(file).split('/').slice(0,-1).join(' / ')
   button.querySelector('small').textContent=(folder?folder+' ・ ':'')+Math.max(.01,file.size/1e6).toLocaleString('ja',{maximumFractionDigits:2})+' MB'
   button.onclick=()=>open(file)
   node.append(button)
 }
 $('more').hidden=visible.length<=limit
 $('more').onclick=()=>list(limit+50)
}

function shelf(show){
 $('shelf').hidden=!show;$('player').hidden=show;$('library').hidden=show
 $('return').hidden=!embedded||!show
 window.scrollTo(0,0)
 if(show)showLast()
}
function close(){
 pause(true)
 navigation++;session?.book.close();session=null;page=null;position=startAt()
 narrator.close();notice();shelf(true)
 if(!last)restore()
}
$('library').onclick=close
async function open(file,knownId){
 ++shelfEpoch
 if(session)close()
 const current=session={book:new PdfBook(),pages:new Map(),file,encrypted:false}
 const {book}=current
 page=null;position=startAt();failed=false;prepared=''
 notice();shelf(false);showPage();controls()
 $('bookName').textContent=file.name
 $('bookName').focus({preventScroll:true})
 say('PDFを開いています…')
 try{
   if(!file.size)throw Error('empty')
   const id=current.id=knownId||await identify(file)
   await recognition.ready
   book.enhance=recognition.active()
   if(session!==current)return
   await book.open(file,async(set,reason)=>{
     current.encrypted=true
     if(session!==current){set(Error('cancel'));return}
     const value=await ask('PDFのパスワード',reason===2?'パスワードが違います。もう一度入力してください。':'パスワードは保存しません。',true)
     if(value===null){current.cancelled=true;set(Error('cancel'))}
     else set(value)
   })
   if(session!==current)return
   current.persist=$('remember').checked&&!current.encrypted
   current.reopened=current.persist&&id===knownId
   if(current.persist){
     last={file,id}
     if(id!==knownId)store.remember(file,id).catch(()=>{
       if(last?.id===id)last=null
       if(session===current)notice('PDFを端末に残せませんでした。次回は同じPDFを選ぶと停止位置を復元できます。')
     })
   }
   const saved=store.bookmark(id)
   await go(saved.n,{saved})
 }catch(error){
   if(session!==current)return
   close()
   if(!current.cancelled)notice(error.name==='PasswordException'?'PDFのパスワードを確認してください。':
    'このPDFを開けませんでした。端末にダウンロード済みの、壊れていないPDFを選んでください。')
 }
}
// Share in-flight OCR between playback and a page turn. Keep only a
// small window of page results in RAM. The latest book may use IndexedDB.
function getPage(current,n){
 if(current.pages.has(n))return current.pages.get(n)
 const job=(async()=>{
   const enhanced=current.book.enhance
   if(current.reopened){
     const cached=await Promise.race([store.pageCache(current.id,n).catch(()=>null),new Promise(ok=>setTimeout(ok,1000))])
     if(cached&&cached.requested===enhanced&&!cached.unavailable)return cached
   }
   if(session!==current)throw Error('closed')
   const row=await current.book.extract(n,'auto',msg=>{
     if(session===current&&position.n===n&&!page)say(msg)
   })
   row.requested=enhanced
   if(current.persist&&session===current)store.cachePage(current.id,row).catch(()=>{})
   return row
 })()
 current.pages.set(n,job)
 job.catch(()=>{if(current.pages.get(n)===job)current.pages.delete(n)})
 if(current.pages.size>10){
   for(const k of current.pages.keys())if(Math.abs(k-position.n)>3)current.pages.delete(k)
 }
 return job
}
function corrected(row){
 const edit=session.changes?.has(row.n)?session.changes.get(row.n):store.edited(session.id,row.n)
 if(!edit)return row
 const phrases=edit.skip?[]:splitPhrases(edit.text)
 return {...row,text:edit.text,phrases,skipped:!phrases.length,method:'edit'}
}

// Page and audio requests have separate lifetimes. Pausing during OCR
// permits the page to finish loading but prevents deferred autoplay.
function bookmark(){
 if(!session?.id||!session.book.total)return
 if(!store.save('position.'+session.id,{...position,total:session.book.total})){
   notice('停止位置を端末に記録できません。この画面を閉じるまで有効です。')
 }
}
function showPage(){
 const total=session?.book.total
 const n=position.n
 $('pageNumber').textContent=total?n+' / '+total+' ページ':'準備中'
 $('page').max=total||1;$('page').value=n
 $('page').setAttribute('aria-valuetext',n+'ページ')
 $('method').textContent=!page?'本文を確認中':page.method==='edit'?(page.skipped?'読み飛ばし指定':'修正済み'):
    page.skipped?'本文なし':(page.method==='ocr'?(page.enhanced?'強化認識':'文字認識'):'PDFの文字')+' ・ '+(page.vertical?'縦書き':'横書き')
 $('caution').hidden=true
 $('ocrOptions').hidden=page?.method!=='ocr'&&page?.method!=='skip'
 if(page?.method==='ocr'){
   $('caution').hidden=false
   const reason=page.unavailable?'強化認識が使えないため、標準の結果を表示しています。':
     page.review?'読み取りが不確かな行が'+page.review+'行あります。':
     page.enhanced?'日本語を'+page.enhanced+'行再確認しました。':'画像から文字を認識しました。'
   $('caution').textContent=reason+'誤りは「原文・修正」で直せます。'
 }
 const node=$('sentences')
 node.replaceChildren()
 if(page)for(const [index,phrase] of page.phrases.entries()){
   const button=document.createElement('button')
   button.textContent=phrase
   button.onclick=()=>jump(index)
   node.append(button)
 }
}
function focusSentence(scroll=true){
 const node=$('sentences'),active=node.children[position.index]
 const prev=node.querySelector('[aria-current]')
 if(prev!==active)prev?.removeAttribute('aria-current')
 if(!active)return
 active.setAttribute('aria-current','true')
 if(!scroll)return
 const area=active.getBoundingClientRect()
 const bottom=$('dock').getBoundingClientRect().top
 if(area.top<2||area.bottom>bottom-7){
   window.scrollBy(0,area.top-Math.max(8,(bottom-area.height)*.4))
 }
}
function controls(){
 if(!session)return
 const total=session.book.total||0,n=position.n,count=page?.phrases.length||0
 $('prevPage').disabled=n<=1
 $('nextPage').disabled=n>=total
 $('page').disabled=total<2
 $('edit').disabled=!page
 $('play').disabled=!playing&&!page
 $('play').setAttribute('aria-pressed',String(playing))
 $('play').querySelector('span').textContent=playing?'一時停止':position.done?'もう一度':
    page?.skipped?'続ける':position.offset||position.seconds||held?'再開':'再生'
 $('play').querySelector('use').setAttribute('href',playing?'#i-pause':'#i-play')
 $('prev').disabled=!page||n<=1&&position.index===0
 $('next').disabled=!page||n>=total&&position.index>=count-1
 $('indicator').textContent=count?(position.index+1)+' / '+count+' 文':''
 $('prepare').hidden=voice.value.engine!=='extra'||!voice.ready()||!count||playing
 if(!preparing){
   $('prepare').textContent=prepared?'このページの音声は準備済み':'このページの音声を先に作る'
   $('prepare').disabled=!!prepared
 }
 $('retry').hidden=!failed
 $('restart').hidden=!position.done
}
async function go(n,{saved,index=0,play=false,delta=1,seek=false}={}){
 const current=session
 if(!current?.book.total)return
 const token=++navigation
 stopAudio()
 const total=current.book.total
 n=bounded(n,1,total)
 playing=play;failed=false;prepared=''
 for(;;){
   position=startAt(n)
   if(saved)Object.assign(position,saved,{n})
   page=null
   showPage();controls();window.scrollTo(0,0)
   say('本文を確認しています…')
   try{
     const raw=await getPage(current,n)
     if(session!==current||token!==navigation)return
     current.raw=raw
     page=corrected(raw)
     const count=page.phrases.length
     if(count){
       position.index=bounded(saved?.index??(index<0?count-1:index),0,count-1)
       const phrase=page.phrases[position.index]
       if(position.phrase!==fingerprint(phrase)){position.offset=0;position.seconds=0}
       position.offset=bounded(position.offset,0,phrase.length-1)
       if(voice.value.engine!=='extra'||position.sound!==soundKey(phrase))position.seconds=0
     }else if((playing||seek)&&n+delta>0&&n+delta<=total){
       n+=delta;saved=null;continue
     }
     showPage()
     if(!count&&playing){
       playing=false;position.done=true
     }
     controls();focusSentence()
     if(position.done)say(count?'最後まで読み終えました。':'ここから先に読み上げる本文はありません。')
     else if(!count)say((page.method==='edit'?'このページは読み飛ばす設定です。':'本文が見つかりません。図や表のページは読み飛ばします。')+
        (n<total?'「続ける」で次の本文へ進みます。':'「原文・修正」から本文を指定できます。'))
     else if(playing)say()
     else say(saved&&(position.n>1||position.index||position.offset||position.seconds)?'前回の位置から再開できます。':'聴きたい文をタップして、開始位置を選べます。')
     bookmark()
     if(playing)speak()
     return
   }catch{
     if(session!==current||token!==navigation)return
     playing=false;failed=true;controls()
     say('このページを読み取れませんでした。再試行するか、ページを移動してください。')
     return
   }
 }
}
function pageAt(n){go(n,{play:playing})}
$('page').oninput=e=>{$('pageNumber').textContent=e.target.value+' / '+session.book.total+' ページ'}
$('page').onchange=e=>pageAt(+e.target.value)
$('prevPage').onclick=()=>pageAt(position.n-1)
$('nextPage').onclick=()=>pageAt(position.n+1)
$('retry').onclick=()=>go(position.n)
function stopAudio(){
 playing=false;held=false;narrator.stop()
 preparation++;preparing=false
}
function pause(hard=false){
 if(!session)return
 narrator.report?.()
 // The system's own pause preserves exact audio until the next tap,
 // even when a mobile voice does not publish text boundaries.
 if(!hard&&playing&&narrator.utterance&&speechSynthesis.speaking){
   try{
     const utterance=narrator.utterance
     speechSynthesis.pause();held=true
     // Chromium dispatches 'pause' asynchronously. Only cancel if the
     // speech engine continued speaking after that grace period.
     setTimeout(()=>{
       if(held&&utterance===narrator.utterance&&!speechSynthesis.paused){
         held=false;narrator.stop();controls()
       }
     },420)
   }catch{}
 }
 const pausing=playing||preparing
 if(held&&!hard)playing=false
 else stopAudio()
 bookmark();controls()
 if(pausing&&page)say('一時停止しました。')
}
function jump(index){
 const play=playing
 if(!page)return
 stopAudio()
 position=startAt(page.n,index)
 playing=play
 focusSentence();controls();bookmark();say()
 if(play)speak()
}
function step(delta){
 if(!page)return
 const i=position.index+delta
 if(i>=0&&i<page.phrases.length)jump(i)
 else if(position.n+delta>=1&&position.n+delta<=session.book.total)
   go(position.n+delta,{index:delta<0?-1:0,play:playing,delta,seek:true})
}
$('prev').onclick=()=>step(-1)
$('next').onclick=()=>step(1)
function soundKey(phrase){
 return fingerprint(voice.key()+'|'+voice.words(phrase).words)
}
function prefetch(){
 if(!page||!playing)return
 if(position.n<session.book.total)getPage(session,position.n+1).catch(()=>{})
 if(voice.value.engine==='extra'){
   const next=page.phrases[position.index+1]
   if(next)narrator.extra.make(voice.words(next).words,voice.value).catch(()=>{})
 }
}
function playbackError(msg){
 stopAudio();controls();bookmark();say(msg)
 $('message').scrollIntoView({block:'center'})
}
function speak(){
 if(!playing||!page)return
 if(!voice.canPlay()){playbackError(voice.why());return}
 const i=position.index,phrase=page.phrases[i]
 if(!phrase){step(1);return}
 const extra=voice.value.engine==='extra'
 const audioId=soundKey(phrase)
 if(position.sound!==audioId)position.seconds=0
 position.phrase=fingerprint(phrase)
 position.sound=audioId
 const {words,map}=voice.words(phrase,extra?0:position.offset)
 controls();focusSentence();bookmark()
 narrator.speak(words,{...voice.value},position.seconds,{
   loading:()=>{
     if(!narrator.extra.ready(words,voice.value))say('音声を作っています。初回はしばらくかかります…')
   },
   start:()=>{if(playing){say();prefetch()}},
   position:(at,seconds)=>{
     if(!playing)return
     if(!extra)position.offset=map[at]??position.offset
     position.seconds=seconds
     bookmark()
   },
   error:playbackError,
   end:()=>{
     if(!playing)return
     if(i+1<page.phrases.length){
       position=startAt(page.n,i+1)
       speak()
     }else if(page.n<session.book.total)go(page.n+1,{play:true})
     else{
       playing=false;position.done=true;position.seconds=position.offset=0
       controls();bookmark();say('最後まで読み終えました。')
       $('message').scrollIntoView({block:'center'})
     }
   }
 })
}
function play(){
 if(playing){pause();return}
 if(!page)return
 if(page.skipped&&!position.done&&page.n===session.book.total){
   say('最後のページです。読み上げる本文はありません。');return
 }
 if(!voice.canPlay()){voice.show();return}
 if(held){
   held=false;playing=true
   try{
     speechSynthesis.resume()
     if(speechSynthesis.speaking&&narrator.utterance){controls();say();return}
   }catch{}
 }
 if(voice.value.engine==='extra'){
   try{narrator.ensureAudio()}catch(e){playbackError(e.message);return}
 }
 if(position.done){go(1,{play:true});return}
 if(page.skipped){go(page.n+1,{play:true});return}
 stopAudio();playing=true;say();speak()
}
$('play').onclick=play
$('restart').onclick=()=>go(1)
$('prepare').onclick=async()=>{
 if(preparing){preparation++;preparing=false;controls();return}
 if(!page)return
 const token=++preparation
 preparing=true
 const {phrases}=page,options={...voice.value}
 try{
   for(const [i,text] of phrases.entries()){
     if(token!==preparation)return
     $('prepare').textContent='音声を準備中 '+(i+1)+' / '+phrases.length+' ・ 中止'
     await narrator.extra.make(voice.words(text).words,options)
   }
   if(token!==preparation)return
   if(phrases.every(t=>narrator.extra.ready(voice.words(t).words,options)))prepared=true
   else say('準備できる長さを超えました。必要な分を順番に合成して再生します。')
 }catch(e){if(token===preparation)say(e.message)}
 finally{if(token===preparation){preparing=false;controls()}}
}

let editing=0
const editor=$('editDialog')
function editBusy(busy){
 for(const name of ['vertical','horizontal','resetText','apply','transcript','exclude'])$(name).disabled=busy
}
function draft(row){
 $('transcript').value=row.text
 $('exclude').checked=row.method==='edit'&&row.skipped
 $('editStatus').textContent=''
}
$('edit').onclick=async()=>{
 if(!page)return
 pause(true)
 const token=++editing
 draft(page);editBusy(false)
 $('editTitle').textContent=page.n+'ページ目の原文・修正'
 editor.querySelector('details').open=false
 editor.showModal()
 editor.querySelector('.inside').scrollTop=0
 try{
   const c=await session.book.preview(page.n)
   if(token!==editing){c.width=c.height=0;return}
   $('image').replaceChildren(c);$('image').scrollTop=0
 }catch{if(token===editing)$('editStatus').textContent='元のページを表示できません。'}
}
editor.onclose=()=>{
 ++editing
 const c=$('image').querySelector('canvas')
 if(c)c.width=c.height=0
 $('image').replaceChildren()
 $('transcript').value=''
}
$('resetText').onclick=()=>draft(session.raw)
for(const name of ['vertical','horizontal'])$(name).onclick=async()=>{
 const token=editing
 editBusy(true)
 $('editStatus').textContent='文字認識を準備しています…'
 try{
   const row=await session.book.extract(page.n,name,msg=>{
     if(token===editing)$('editStatus').textContent=msg
   })
   if(token!==editing)return
   if(!row.text){$('editStatus').textContent='本文を認識できませんでした。下書きを残しています。';return}
   draft(row)
   $('editStatus').textContent='認識した本文を確認し、「反映する」を押してください。'
 }catch{if(token===editing)$('editStatus').textContent='再認識できませんでした。'}
 finally{if(token===editing)editBusy(false)}
}
$('apply').onclick=()=>{
 const n=page.n,text=normalize($('transcript').value),skip=$('exclude').checked
 const changed=skip||text!==session.raw.text
 if(changed&&!skip&&!splitPhrases(text).length){
   $('editStatus').textContent='本文を入力するか、読み飛ばす設定にしてください。';return
 }
 const edit=changed?{text,skip}:null
 if(!session.changes)session.changes=new Map()
 session.changes.set(n,edit)
 if(session.encrypted)notice('保護されたPDFの修正はこの本を閉じるまで有効です。')
 else if(!store.save('edit.'+session.id+'.'+n,edit))notice('修正を保存できません。別の本を開くまで有効です。')
 const saved=page.text===text&&page.skipped===skip?{...position}:startAt(n,Math.min(position.index,Math.max(0,splitPhrases(text).length-1)))
 editor.close()
 go(n,{saved})
}

function ready(){
 $('offline').className='ok'
 $('offline').textContent='オフライン対応済み'
}
async function offline(){
 try{
   if(!navigator.serviceWorker)throw Error()
   const service=navigator.serviceWorker
   const registration=await service.register('./sw.js')
   if(registration.active&&service.controller)ready()
   else{
     service.addEventListener('controllerchange',ready,{once:true})
     const worker=registration.installing
     worker?.addEventListener('statechange',()=>{
       if(worker.state==='redundant'&&!registration.active)$('offline').textContent='通信時に再度開いてください'
     })
     await service.ready
     if(service.controller)ready()
   }
 }catch{$('offline').textContent='オフライン未設定'}
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){narrator.report?.();bookmark()}
})
window.addEventListener('pagehide',()=>{
 voice.stopTest();pause(true);narrator.close()
})
if(embedded){
 $('return').hidden=false
 $('return').onclick=()=>{pause(true);parent.postMessage({type:'listen-close'},location.origin)}
 window.addEventListener('message',e=>{
   if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='listen-open')return
   if(e.data.file instanceof File)open(e.data.file)
 })
 parent.postMessage({type:'listen-ready'},location.origin)
}
restore()
offline()
