import {read,save,clearClips} from './reader-store.js'
import {normalize,pronunciation} from './reader-text.js'
import {defaults,profiles,available,chooseVoice,noVoice} from './reader-voice.js'
import {packageSize,lightSize,installPack,deletePack,hasPack} from './reader-package.js'

const $=id=>document.getElementById(id)
const sampleText='朝の光が窓から差し込み、静かな一日が始まります。'
const genderLabel={male:'男性',female:'女性',unknown:'性別未分類'}
const packNames={light:'軽量音声',extra:'追加音声'}
const size=n=>Math.ceil(n/1e6)+' MB'
const speed=rate=>Number(rate.toFixed(2))+'倍'
const value={...defaults(),...read('settings',{})}
if(!['extra','light','local'].includes(value.engine))value.engine='local'
if(value.engine==='light')value.gender='female'
if(!['auto','female','male'].includes(value.gender))value.gender='auto'
if(!Object.hasOwn(profiles,value.age))value.age='adult'
if(!(+value.rate>=.7&&+value.rate<=1.5))value.rate=1
let entries=read('dictionary',[])
if(!Array.isArray(entries))entries=[]
entries=entries.filter(v=>Array.isArray(v)&&v.length===2&&v.every(x=>typeof x==='string'))

export function settings(narrator,pause,changed,confirm){
 const installed={local:true,extra:false,light:false}
 let loading=null,testing=false,prior=null
 const dialog=$('voiceDialog')
 const check=$('soundCheck')
 const ready=()=>installed[value.engine]
 const words=(text,start=0)=>pronunciation(text,entries,start)
 const key=()=>[value.engine,chooseVoice(value)?.id,value.age,value.rate].join('/')
 function render(){
   const light=value.engine==='light',list=available(value),selected=chooseVoice(value)
   const bytes=light?lightSize:packageSize
   const name=packNames[value.engine]
   for(const button of $('engines').children){
     button.setAttribute('aria-pressed',button.dataset.engine===value.engine)
     button.disabled=!!loading
   }
   $('gender').disabled=light
   $('gender').value=value.gender;$('age').value=value.age
   $('rate').value=value.rate;$('rateNumber').textContent=speed(value.rate)
   $('voice').replaceChildren()
   for(const v of list)$('voice').add(new Option(v.name.replace(/ - Japanese.*$/i,'')+'（'+genderLabel[v.gender]+'）',v.id))
   if(selected)$('voice').value=selected.id
   else $('voice').add(new Option('該当する声がありません',''))
   $('voice').disabled=!selected
   $('engineHelp').textContent=light?
    '待ち時間を短くしたいときにおすすめです。女性の声で数文先まで準備します。'+(ready()?'オフラインで使えます。':'初回だけ約'+size(bytes)+'のデータが必要です。'):
    value.engine==='extra'?
    (ready()?'再生しながら次の文を合成します。間が空くときは「軽量音声」に切り替えられます。':
      '女性4種類と男性1種類の日本語音声を端末で合成します。初回のみ約'+size(bytes)+'のデータを取得します。Wi-Fiをおすすめします。'):
    '端末に入っている日本語音声を使います。高品質の声がある場合は優先して選びます。'
   $('voiceHelp').textContent=selected?'':(value.gender!=='auto'?
    'この性別の声が見つかりません。「すべて」に切り替えるか、追加音声をお試しください。':
    '端末の日本語音声が見つかりません。iPhoneの設定で日本語の声を追加するか、「追加音声」をお使いください。')
   $('package').hidden=ready()
   $('install').textContent=loading?'取得を中止する':(name||'音声データ')+'を取得（約'+size(bytes)+'）'
   $('switchLight').hidden=light
   $('switchLight').disabled=!!loading
   $('switchLight').textContent=installed.light?'軽量音声に切り替える':'軽量音声を取得（約'+size(lightSize)+'）'
   $('removePack').disabled=!!loading
   $('sample').disabled=!selected||!ready()
   $('speed').textContent=speed(value.rate)
   $('speed').setAttribute('aria-label','読み上げ速度 '+speed(value.rate)+'、変更する')
   $('currentVoice').querySelector('span').textContent=!ready()?name+'を取得':selected?
      selected.name.replace(/ - Japanese.*$/i,'')+'・'+profiles[value.age].label:'声を選ぶ'
 }
 function stopTest(keepCheck=false){
   if(keepCheck!==true&&!check.paused)check.pause()
   if(!testing)return
   narrator.stop();testing=false
   $('sample').querySelector('span').textContent='この声を試す'
   $('testStatus').textContent=''
 }
 function change(delta){
   stopTest();$('testStatus').textContent=''
   if(delta.engine&&value.engine!==delta.engine){
     narrator.extra.close()
     $('packStatus').textContent=''
   }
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
 function help(){
   if(!dialog.open)show()
   $('audioHelp').open=true
   $('audioHelp').scrollIntoView({block:'nearest'})
 }
 $('audioHelp').ontoggle=()=>{
   if(!$('audioHelp').open){check.pause();return}
   narrator.playbackSession()
   check.preload='metadata'
   $('audioHelp').scrollIntoView({block:'nearest'})
 }
 check.onplay=()=>{stopTest(true);narrator.playbackSession()}
 check.onerror=()=>{
   $('testStatus').textContent='確認用の音声を開けませんでした。通信できる状態でアプリを開き直してください。'
 }
 $('settings').onclick=$('currentVoice').onclick=()=>show()
 $('speed').onclick=()=>show(true)
 dialog.addEventListener('close',()=>{
   stopTest()
   if(!ready()&&!loading&&installed[prior?.engine])change(prior)
   else changed()
 })
 function selectEngine(engine){
   if(value.engine===engine||loading)return
   const gender=engine==='light'?'female':value.engine==='light'?'auto':value.gender
   change({engine,gender,voice:''})
 }
 for(const btn of $('engines').children)btn.onclick=()=>selectEngine(btn.dataset.engine)
 $('switchLight').onclick=()=>{
   selectEngine('light')
   $('audioHelp').open=false
   dialog.querySelector('.inside').scrollTop=0
   if(!ready())$('install').click()
   else $('testStatus').textContent='軽量音声に切り替えました。「完了」を押して再生してください。'
 }
 $('gender').onchange=e=>change({gender:e.target.value,voice:''})
 $('voice').onchange=e=>change({voice:e.target.value})
 $('age').onchange=e=>change({age:e.target.value})
 $('rate').oninput=e=>change({rate:+e.target.value})
 $('sample').onclick=()=>{
   if(testing){stopTest();return}
   check.pause()
   testing=true
   $('sample').querySelector('span').textContent='試聴を止める'
   narrator.speak(sampleText,{...value},0,{
     gesture:true,
     loading:()=>{$('testStatus').textContent='試聴用の音声を作っています…'},
     start:()=>{$('testStatus').textContent=sampleText},
     end:stopTest,error:msg=>{stopTest();$('testStatus').textContent=msg;help()}
   })
 }
 $('install').onclick=async()=>{
   if(loading){loading.abort();return}
   const kind=value.engine
   const bytes=kind==='light'?lightSize:packageSize
   loading=new AbortController()
   const meter=$('download')
   meter.hidden=false;meter.max=bytes;meter.value=0
   $('packStatus').textContent='音声データを確認しています…'
   render()
   try{
     let shown=-1
     await installPack(n=>{
       meter.value=n
       const percent=Math.floor(n*100/bytes)
       if(percent!==shown){
         shown=percent
         $('packStatus').textContent=percent>=100?'保存を確認中…':percent+'% 取得しました。'
       }
     },loading.signal,kind)
     installed[kind]=true;installed.light=true;$('packStatus').textContent=''
     if(value.engine===kind&&dialog.open)$('testStatus').textContent=packNames[kind]+'を使えるようになりました。「完了」を押して再生してください。'
   }catch(e){
     $('packStatus').textContent=e.name==='AbortError'?'取得を中止しました。もう一度押すと、未取得のファイルから再開します。':
       e.name==='QuotaExceededError'?'保存容量が不足しています。端末の空き容量を確認してください。':
       e instanceof TypeError?'取得できませんでした。通信環境を確認し、再試行してください。':e.message
   }finally{loading=null;meter.hidden=true;render();changed()}
 }
 $('removePack').onclick=async()=>{
   if(!await confirm('音声データを削除しますか？','軽量音声・追加音声のデータを、ダウンロード途中の分も含めて消去します。読み方の辞書は残ります。'))return
   stopTest();narrator.close()
   try{
     await deletePack();installed.light=installed.extra=false
     await clearClips().catch(()=>{})
     if(value.engine!=='local')selectEngine('local')
     $('packStatus').textContent=''
     $('testStatus').textContent='音声データを削除しました。'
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
 Promise.all([hasPack('light'),hasPack('extra')]).then(([light,extra])=>{
   installed.light=light;installed.extra=extra;render();changed()
 }).catch(()=>{})
 return {value,ready,words,key,show,help,stopTest,canPlay:()=>ready()&&!!chooseVoice(value),
   hasLight:()=>installed.light,useLight:()=>{if(installed.light)selectEngine('light')},
   why:()=>!ready()?'「声の設定」で音声データを取得するか、端末の声に切り替えてください。':noVoice}
}
