import {installPack,hasPack,deletePack,recognitionSize} from './reader-package.js'
import {save,read} from './reader-store.js'
const $=id=>document.getElementById(id)

export function recognitionOptions(pause,update,confirm){
 let installed=false,loading=null
 const dialog=$('recognition')
 const active=()=>installed&&$('enhance').checked
 function render(){
   $('enhanceLabel').hidden=!installed
   $('getModel').hidden=installed
   $('getModel').textContent=loading?'取得を中止する':'認識データを取得（約'+Math.round(recognitionSize/1e6)+' MB）'
   $('deleteModel').disabled=!!loading
   $('enhanceMode').textContent=active()?'強化':'標準'
   $('ocrOptions').textContent=active()?'認識の設定':'文字認識を強化'
 }
 const ready=hasPack('ocr').then(ok=>{
   installed=ok
   $('enhance').checked=read('enhance',true)
   render()
 }).catch(render)
 $('recognitionOptions').onclick=$('ocrOptions').onclick=()=>{
   pause()
   dialog.showModal()
 }
 function change(){
   save('enhance',$('enhance').checked);render();update(active())
 }
 $('enhance').onchange=change
 $('getModel').onclick=async()=>{
   if(loading){loading.abort();return}
   const meter=$('modelProgress')
   meter.max=recognitionSize;meter.value=0;meter.hidden=false
   loading=new AbortController();render()
   $('recognitionStatus').textContent='取得を始めています…'
   try{
     let shown=-1
     await installPack(n=>{
       meter.value=n
       const percent=Math.floor(n*100/recognitionSize)
       if(shown!==percent){
         shown=percent
         $('recognitionStatus').textContent=percent>=100?'保存を確認中…':percent+'% 取得しました。'
       }
     },loading.signal,'ocr')
     installed=true
     $('enhance').checked=true
     $('recognitionStatus').textContent='文字認識を強化しました。認識済みのページは必要に応じて読み直します。'
     change()
   }catch(e){
     $('recognitionStatus').textContent=e.name==='AbortError'?'中止しました。次回は残りのファイルから取得します。':
       e.name==='QuotaExceededError'?'端末の空き容量をご確認ください。':e instanceof TypeError?'通信状態をご確認のうえ、もう一度お試しください。':e.message
   }finally{loading=null;meter.hidden=true;render()}
 }
 $('deleteModel').onclick=async()=>{
   if(!await confirm('追加の文字認識データを消去しますか？','標準の文字認識は引き続き使えます。本文の修正と停止位置は残ります。'))return
   try{
     await deletePack('ocr')
     installed=false;render();update(false)
     $('recognitionStatus').textContent='追加データを削除しました。'
   }catch{$('recognitionStatus').textContent='データを削除できませんでした。'}
 }
 render()
 return {ready,active}
}
