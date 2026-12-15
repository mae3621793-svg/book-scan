import {read,save} from './reader-store.js'
import {normalize,pronunciation} from './reader-text.js'
import {defaults,profiles,available,chooseVoice,noVoice} from './reader-voice.js'
import {packageSize,installPack,deletePack,hasPack} from './reader-package.js'

const $=id=>document.getElementById(id)
const sampleText='朝の光が窓から差し込み、静かな一日が始まります。'
const genderLabel={male:'男性',female:'女性',unknown:'性別未分類'}
const size=Math.ceil(packageSize/1e6)+' MB'
const speed=rate=>Number(rate.toFixed(2))+'倍'
const value={...defaults(),...read('settings',{})}
if(!['extra','local'].includes(value.engine))value.engine='local'
if(!['auto','female','male'].includes(value.gender))value.gender='auto'
if(!Object.hasOwn(profiles,value.age))value.age='adult'
if(!(+value.rate>=.7&&+value.rate<=1.5))value.rate=1
let entries=read('dictionary',[])
if(!Array.isArray(entries))entries=[]
entries=entries.filter(v=>Array.isArray(v)&&v.length===2&&v.every(x=>typeof x==='string'))

export function settings(narrator,pause,changed,confirm){
 let installed=false,loading=null,testing=false,prior=null
 const dialog=$('voiceDialog')
 const ready=()=>value.engine==='local'||installed
 const words=(text,start=0)=>pronunciation(text,entries,start)
 const key=()=>[value.engine,chooseVoice(value)?.id,value.age,value.rate].join('/')
 function render(){
   const extra=value.engine==='extra',list=available(value),selected=chooseVoice(value)
   for(const button of $('engines').children)button.setAttribute('aria-pressed',button.dataset.engine===value.engine)
   $('gender').value=value.gender;$('age').value=value.age
   $('rate').value=value.rate;$('rateNumber').textContent=speed(value.rate)
   $('voice').replaceChildren()
   for(const v of list)$('voice').add(new Option(v.name.replace(/ - Japanese.*$/i,'')+'（'+genderLabel[v.gender]+'）',v.id))
   if(selected)$('voice').value=selected.id
   else $('voice').add(new Option('該当する声がありません',''))
   $('voice').disabled=!selected
   $('engineHelp').textContent=extra?
    (installed?'追加音声は保存済みです。文ごとに端末で音声を作るため、再生までに時間がかかることがあります。':
      '女性4種類と男性1種類の日本語音声を端末で合成します。初回のみ約'+size+'のデータを取得します。Wi-Fiをおすすめします。'):
    '端末に入っている日本語音声を使います。高品質の声がある場合は優先して選びます。'
   $('voiceHelp').textContent=selected?'':(value.gender!=='auto'?
    'この性別の声が見つかりません。「すべて」に切り替えるか、追加音声をお試しください。':
    '端末の日本語音声が見つかりません。iPhoneの設定で日本語の声を追加するか、「追加音声」をお使いください。')
   $('package').hidden=!extra||installed
   $('install').textContent=loading?'取得を中止する':'追加音声を取得（約'+size+'）'
   $('removePack').disabled=!!loading
   $('sample').disabled=!selected||!ready()
   $('speed').textContent=speed(value.rate)
   $('speed').setAttribute('aria-label','読み上げ速度 '+speed(value.rate)+'、変更する')
   $('currentVoice').querySelector('span').textContent=!ready()?'追加音声を取得':selected?
      selected.name.replace(/ - Japanese.*$/i,'')+'・'+profiles[value.age].label:'声を選ぶ'
 }
 function stopTest(){
   if(!testing)return
   narrator.stop();testing=false
   $('sample').querySelector('span').textContent='この声を試す'
   $('testStatus').textContent=''
 }
 function change(delta){
   stopTest();$('testStatus').textContent=''
   Object.assign(value,delta)
   if(!save('settings',value))$('testStatus').textContent='設定はこの画面を閉じるまで有効です。'
   render();changed()
 }
 function show(rate=false){
   pause()
   prior={...value}
   render()
   dialog.showModal()
   dialog.querySelector('.inside').scrollTop=0
   if(rate)$('rate').focus()
 }
 $('settings').onclick=$('currentVoice').onclick=()=>show()
 $('speed').onclick=()=>show(true)
 dialog.addEventListener('close',()=>{
   stopTest()
   if(!ready()&&!loading&&prior?.engine==='local')change(prior)
   else changed()
 })
 for(const btn of $('engines').children)btn.onclick=()=>{
    if(value.engine!==btn.dataset.engine)change({engine:btn.dataset.engine,voice:''})
 }
 $('gender').onchange=e=>change({gender:e.target.value,voice:''})
 $('voice').onchange=e=>change({voice:e.target.value})
 $('age').onchange=e=>change({age:e.target.value})
 $('rate').oninput=e=>change({rate:+e.target.value})
 $('sample').onclick=()=>{
   if(testing){stopTest();return}
   testing=true
   $('sample').querySelector('span').textContent='試聴を止める'
   narrator.speak(sampleText,{...value},0,{
     loading:()=>{$('testStatus').textContent='試聴用の音声を作っています…'},
     start:()=>{$('testStatus').textContent=sampleText},
     end:stopTest,error:msg=>{stopTest();$('testStatus').textContent=msg}
   })
 }
 $('install').onclick=async()=>{
   if(loading){loading.abort();return}
   loading=new AbortController()
   const meter=$('download')
   meter.hidden=false;meter.max=packageSize;meter.value=0
   $('packStatus').textContent='音声データを確認しています…'
   render()
   try{
     let shown=-1
     await installPack(n=>{
       meter.value=n
       const percent=Math.floor(n*100/packageSize)
       if(percent!==shown){
         shown=percent
         $('packStatus').textContent=percent>=100?'保存を確認中…':percent+'% 取得しました。'
       }
     },loading.signal)
     installed=true;$('packStatus').textContent=''
     if(value.engine==='extra'&&dialog.open)$('testStatus').textContent='追加音声を使えるようになりました。'
   }catch(e){
     $('packStatus').textContent=e.name==='AbortError'?'取得を中止しました。もう一度押すと、未取得のファイルから再開します。':
       e.name==='QuotaExceededError'?'保存容量が不足しています。端末の空き容量を確認してください。':
       e instanceof TypeError?'取得できませんでした。通信環境を確認し、再試行してください。':e.message
   }finally{loading=null;meter.hidden=true;render();changed()}
 }
 $('removePack').onclick=async()=>{
   if(!await confirm('追加音声を削除しますか？','ダウンロード途中の分も含めて端末から消去します。読み方の辞書は残ります。'))return
   stopTest();narrator.close()
   try{
     await deletePack();installed=false
     if(value.engine==='extra')change({engine:'local',voice:''})
     $('packStatus').textContent=''
     $('testStatus').textContent='追加音声を削除しました。'
   }catch{$('testStatus').textContent='削除できませんでした。'}
   render();changed()
 }
 function listTerms(){
   $('wordCount').textContent='（'+entries.length+'件）'
   $('words').replaceChildren()
   for(const [term,ruby] of entries){
     const row=document.createElement('div'),text=document.createElement('span')
     row.className='bar'
     text.textContent=term+' → '+ruby
     const del=document.createElement('button')
     del.type='button';del.className='link danger';del.textContent='削除'
     del.setAttribute('aria-label',term+'の読み方を削除')
     del.onclick=()=>updateTerms(entries.filter(([name])=>name!==term),'削除しました。')
     row.append(text,del);$('words').append(row)
   }
 }
 function updateTerms(next,msg){
   entries=next
   $('wordStatus').textContent=save('dictionary',entries)?msg:'保存できません。この画面を閉じるまで有効です。'
   listTerms();changed()
 }
 $('entry').onsubmit=e=>{
   e.preventDefault()
   const key=normalize($('term').value),reading=normalize($('kana').value)
   if(!key||!/[ぁ-んァ-ヶ]/u.test(reading)||!/^[ぁ-んァ-ヶー・、 ]+$/u.test(reading)){
      $('wordStatus').textContent='読みはひらがなかカタカナで入力してください。';return
   }
   updateTerms([[key,reading],...entries.filter(([name])=>name!==key)],'登録しました。')
   $('term').value=$('kana').value=''
 }
 if(globalThis.speechSynthesis)speechSynthesis.addEventListener?.('voiceschanged',render)
 listTerms();render()
 hasPack().then(found=>{installed=found;render();changed()}).catch(()=>{})
 return {value,ready,words,key,show,stopTest,canPlay:()=>ready()&&!!chooseVoice(value),
   why:()=>!ready()?'「声の設定」で追加音声を取得するか、端末の声に切り替えてください。':noVoice}
}
