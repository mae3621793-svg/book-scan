// Pure Japanese text utilities. No DOM, voice engine, or scanner state.
const jp=/[一-龯々〆〇ぁ-んァ-ヶー]/u
export function normalize(value){
 return String(value||'').normalize('NFKC')
  .replace(/⻑/g,'長').replace(/⻘/g,'青').replace(/⻩/g,'黄').replace(/⻄/g,'西')
  .replace(/[\u0000-\u0008\u000b-\u001f\u00ad\u200b-\u200f\ufeff]/g,'')
  .replace(/[ \t\u00a0]+/g,' ').replace(/ *\n */g,'\n')
  .replace(/([ぁ-んァ-ヶー一-龯々〇。、？！」』）)]) +/gu,'$1')
  .replace(/ +(?=[ぁ-んァ-ヶー一-龯々〇。、？！」『「（(])/gu,'')
  .replace(/ +([,.:;!?])/g,'$1').replace(/\n{3,}/g,'\n\n').trim()
}
export function splitPhrases(input){
 const lines=[]
 const add=value=>{
  let text=value.trim()
  if(!/[\p{L}\p{N}]/u.test(text))return
  // Preserve the sentence melody where possible. Keep long sentences
  // within the browser's utterance limit and avoid splitting surrogate pairs.
  while(text.length>72){
   const before=text.slice(0,68)
   let at=0
   for(const re of [/[、，,；;：:…]/gu,/[はがをでともにへやの]| +/gu]){
    for(const m of before.matchAll(re))if(m.index>=24)at=m.index+m[0].length
    if(at)break
   }
   if(!at)at=before.length-(/[\uD800-\uDBFF]$/.test(before)?1:0)
   lines.push(text.slice(0,at));text=text.slice(at).trim()
  }
  if(text)lines.push(text)
 }
 const text=normalize(input)
 for(const part of text.split(/\n+/)){
  let first=0
  for(const m of part.matchAll(/(?:[。!?]+|[.](?=\s|$))["'”’」』】)]*/gu)){
   const end=m.index+m[0].length
   add(part.slice(first,end));first=end
  }
  add(part.slice(first))
 }
 return lines
}
const terms={
 PDF:'ピー・ディー・エフ',OCR:'オーシーアール',AI:'エーアイ',SNS:'エスエヌエス',
 URL:'ユーアールエル',QR:'キューアール',USB:'ユーエスビー',IT:'アイティー',
 PC:'ピーシー',iPhone:'アイフォーン',iPad:'アイパッド',WiFi:'ワイファイ','Wi-Fi':'ワイファイ'
}
const special=/^(?:([0-9]{4})[\/.-]([01]?[0-9])[\/.-]([0-3]?[0-9])|([0-2]?\d):([0-5]\d)|(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)%|(\d{1,3}(?:,\d{3})+(?:\.\d+)?)|([A-Za-z][A-Za-z-]*))/
const furigana=/^(?:[|｜]?([一-龯々ヶヵ]{1,14})《([ァ-ヶぁ-んー・]{1,32})》|([一-龯々ヶヵ]{1,9})\(([ァ-ヶぁ-んー]{2,20})\))/
function readSpecial(text){
 const m=text.match(special)
 if(!m)return
 if(m[1]&&+m[2]>=1&&+m[2]<=12&&+m[3]>=1&&+m[3]<=31)return [m[0],m[1]+'年'+Number(m[2])+'月'+Number(m[3])+'日']
 if(m[4]&&+m[4]<24)return [m[0],Number(m[4])+'時'+(+m[5]?Number(m[5])+'分':'')]
 if(m[6])return [m[0],m[6].replace(/,/g,'')+'パーセント']
 if(m[7])return [m[0],m[7].replace(/,/g,'')]
 if(m[8])return [m[0],Object.hasOwn(terms,m[0])?terms[m[0]]:m[0]]
}
// Map each spoken character back to the original sentence so a bookmark
// can never land in the middle of a kana substitution.
export function pronunciation(text,entries=[],start=0){
 const dict=entries.filter(([key,value])=>key&&value).slice().sort((a,b)=>b[0].length-a[0].length)
 const map=[]
 let words=''
 for(let i=start;i<text.length;){
  // A reading written directly in the book takes precedence over a
  // dictionary entry for the same spelling (日本橋 in Tokyo or Osaka).
  const ruby=text.slice(i).match(furigana)
  let pair=ruby?[ruby[0],ruby[2]||ruby[4]]:dict.find(([key])=>text.startsWith(key,i))
  if(!pair)pair=readSpecial(text.slice(i))
  const source=pair?.[0]||String.fromCodePoint(text.codePointAt(i))
  const spoken=pair?.[1]||source
  for(let j=0;j<spoken.length;j++)map.push(i)
  words+=spoken;i+=source.length
 }
 return {words,map}
}
export function isLabel(s){
 return !s||/^(?:(?:page|p[.])\s*)?[—‒–―ー-]?\s*\d{1,5}\s*(?:ページ|頁|[—‒–―ー-])?$/i.test(s)
  ||/^[【[(<〈《「]?(?:図表|図|表|写真|グラフ|イラスト|fig(?:ure)?[.]?|table)\s*[\d一二三四五六七八九十]+(?:[-.・:、】)\]>〉》」\s]|$)/i.test(s)
  ||/^(?:出典|図版|写真提供|撮影|イラスト|画像提供)\s*[:=]/.test(s)
}
export function prose(s){
 if(isLabel(s))return false
 const clean=s.replace(/\s/g,'')
 const letters=clean.match(/\p{L}/gu)?.length||0
 if(letters<2||letters/clean.length<.38)return false
 if((s.match(/\d+(?:[,./]\d+)?/g)?.length||0)>3&&!/[。!?]/.test(s)&&!/[ぁ-ん]{2,}/.test(s))return false
 return jp.test(s)||/[A-Za-z]{3}/.test(s)
}
export function joinLines(lines){
 let out=''
 for(const row of lines){
  const s=normalize(row.s)
  if(!s)continue
  if(out&&(row.breakBefore||row.heading||/[。!?][」』)”]?$/u.test(out)))out+='\n'
  else if(/[A-Za-z]$/.test(out)&&/^[A-Za-z]/.test(s))out+=' '
  else if(/[a-z]-$/i.test(out)&&/^[a-z]/.test(s))out=out.slice(0,-1)
  out+=s
  if(row.heading)out+='\n'
 }
 return normalize(out)
}
