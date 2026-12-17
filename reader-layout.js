import {normalize,prose,isLabel,joinLines} from './reader-text.js'

const median=a=>a.length?a.slice().sort((x,y)=>x-y)[a.length>>1]:0
const jp=/[ぁ-んァ-ヶ一-龯々]/u
const digits=/^[\d.,¥%+:/〜年円月日-]+$/
const caption=/^(?:[【[(〈「]?)(?:図表?|写真|グラフ|表|イラスト|fig(?:ure)?[.]?|table)\s*[\d一二三四五六七八九十]/i

// Identify the white gutters, picture regions and rules on a small raster.
// The original canvas is retained for OCR; no change is made to the PDF.
export function measurePage(canvas){
 const c=document.createElement('canvas')
 const k=Math.min(1,900/Math.max(canvas.width,canvas.height))
 const w=c.width=Math.round(canvas.width*k),h=c.height=Math.round(canvas.height*k)
 if(!w||!h)throw Error('ページの寸法を読み取れませんでした。')
 const ctx=c.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(canvas,0,0,w,h)
 const data=ctx.getImageData(0,0,w,h).data
 c.width=c.height=0
 const n=w*h,gray=new Uint8Array(n),ink=new Uint8Array(n)
 const marks=new Uint8Array(n),seen=new Uint8Array(n)
 const queue=new Uint32Array(n),boxes=[],vLines=[],hLines=[]
 for(let i=0;i<n;i++){
   const a=4*i
   gray[i]=(data[a]+data[a+1]*2+data[a+2])/4
 }
 const step=Math.max(12,Math.round(Math.min(w,h)*.045))
 const rows=new Uint32Array(h),cols=new Uint32Array(w)
 for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
   const x1=Math.min(x+step,w),y1=Math.min(y+step,h)
   const hist=new Uint16Array(256)
   for(let j=y;j<y1;j++)for(let i=x;i<x1;i++)hist[gray[j*w+i]]++
   const needed=(x1-x)*(y1-y)*.875
   let white=0,m=0
   while(white<255&&(m+=hist[white])<needed)white++
   // A shadow on the far leaf can put the *paper* below 178. Marking
   // that entire region as ink joins many columns to a thumb or the desk.
   // Keep the background mask for truly dark tiles and use local contrast
   // on shaded paper. The original photo is never modified.
   const threshold=white>=110?Math.max(Math.min(178,white-22),white-38):178
   for(let j=y;j<y1;j++)for(let i=x;i<x1;i++){
     const p=j*w+i
     if(gray[p]<threshold)ink[p]=1
   }
 }
 // Connected components let us mask photos, solid illustrations, and
 // grid outlines even when their cells contain selectable words.
 let glyphs=0
 for(let p=0;p<n;p++){
   if(!ink[p]||seen[p])continue
   let z=1,l=w,t=h,r=0,b=0
   queue[0]=p;seen[p]=1
   for(let i=0;i<z;i++){
     const q=queue[i],x=q%w,y=q/w|0
     l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
     for(let dj=-1;dj<=1;dj++)for(let di=-1;di<=1;di++){
       const next=q+dj*w+di
       if(x+di>=0&&x+di<w&&ink[next]&&!seen[next]){
         queue[z++]=next;seen[next]=1
       }
     }
   }
   const dx=r-l+1,dy=b-t+1
   if(dx>w*.19&&dy<Math.max(4,h*.015))hLines.push({l,r,t,b})
   if(dy>h*.12&&dx<Math.max(4,w*.018))vLines.push({l,r,t,b})
   const drawing=dx>w*.125&&dy>h*.045||dx>w*.077&&dy>h*.095
   if(drawing&&z>Math.min(w,h)*.24){
     // A nearly empty border around an entire page is not an illustration.
     // A dark tabletop can be connected to the bottom shadow by a
     // very thin bridge. Mask the actual silhouette of this margin,
     // not the bounding rectangle spanning neighbouring text.
     const edge=l<w*.02||r>w*.98
     const followsMargin=boxes.some(q=>q.margin&&q.b>=t-12&&q.t<t&&(l<w*.02?q.l===0:q.r===w-1))
     const wideMargin=edge&&dx<w*.56&&dy>h*.24&&(b>h*.98||t<h*.02)&&(z>n*.045||followsMargin)
     if(edge&&dy>h*.24&&(dx<w*.32||wideMargin)){
       // A thumb and a narrow strip of book cover may be connected.
       // Mask their contour in short bands to protect the last column.
       const width=new Int32Array(Math.ceil(h/8))
       for(let i=0;i<z;i++){
         const v=queue[i],j=Math.floor(v/w/8),span=l<w*.02?v%w:w-1-v%w
         width[j]=Math.max(width[j],span)
       }
       for(let j=0;j<width.length;j++)if(width[j]>0)boxes.push({
         l:l<w*.02?0:w-1-width[j],r:l<w*.02?width[j]:w-1,t:j*8,b:Math.min(h-1,j*8+7),margin:true})
     }else if(dx*dy<n*.78||z>n*.135)boxes.push({l,r,t,b})
   }else if(dx>1&&dy>1&&z>=4&&dx<=w*.10&&dy<=h*.075){
     glyphs++
     for(let i=0;i<z;i++)marks[queue[i]]=1
   }
 }
 // Tables drawn using separate, non-intersecting horizontal strokes.
 for(let j=0;j<hLines.length;j++){
   const a=hLines[j]
   const lines=hLines.filter(v=>Math.abs(a.l-v.l)<w*.04&&Math.abs(a.r-v.r)<w*.04&&v.t>=a.t)
   if(lines.length<3)continue
   let prev=a
   for(const line of lines){
     if(line.t-prev.b>h*.12)break
     prev=line
   }
   if(prev.b-a.t>h*.045&&lines[2].t<=prev.b)boxes.push({l:a.l,r:a.r,t:a.t,b:prev.b})
 }
 const masked=new Uint8Array(n)
 for(const z of boxes)for(let y=z.t;y<=z.b;y++)masked.fill(1,y*w+z.l,y*w+z.r+1)
 let count=0
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x
   if(masked[i]||y<h*.025||y>h*.967||x<w*.017||x>w*.983)marks[i]=0
   if(marks[i]){
     rows[y]++;cols[x]++;count++
   }
 }
 const energy=a=>a.reduce((s,x)=>s+x*x,0)*a.length/Math.max(1,count*count)
 const col=energy(cols),row=energy(rows)
 const gaps=[]
 const top=Math.round(h*.03),bot=Math.round(h*.967)
 let y0=top
 for(let y=top;y<=bot;y++){
   if(rows[y]<w*.007&&y<bot)continue
   if(y-y0>h*.026)gaps.push([y0,y])
   y0=y+1
 }
 let bodyTop=0,bodyEnd=h
 for(const [a,b] of gaps){
   if(a<h*.09&&b<h*.19&&b-a>h*.027)bodyTop=(a+b)/2
   if(a>h*.8&&b>h*.925)bodyEnd=Math.min(bodyEnd,(a+b)/2)
 }
 let vertical=col>row*1.02
 // A large horizontal chart can outweigh the vertical body in the
 // page-wide projection. Compare the continuous body above its gutter.
 for(const [a,b] of gaps){
   if(a<h*.33||a>h*.8||b-a<h*.043)continue
   const top=Math.round(bodyTop),xs=new Uint32Array(w)
   for(let y=top;y<a;y++)for(let x=0;x<w;x++)if(marks[y*w+x])xs[x]++
   if(energy(xs)>energy(rows.slice(top,a))*1.32&&rows.slice(top,a).filter(x=>x>w*.014).length>(a-top)*.62){
     vertical=true
     const below=rows.slice(b,Math.round(bodyEnd))
     if(below.filter(x=>x<w*.01).length>below.length*.28||boxes.some(q=>!q.margin&&q.t>=a&&q.r-q.l>w*.16))
       bodyEnd=Math.min(bodyEnd,a+Math.min(8,(b-a)/2))
   }
 }
 if(vertical){
   // Keep long columns above or beside a figure. A distinct panel below
   // the reading area has a blank horizontal strip before it.
   for(const [a,b] of gaps){
     if(a<h*.32||a>h*.83)continue
     const lower=boxes.some(q=>!q.margin&&q.t>=a&&q.r-q.l>w*.16)
     if(lower&&b-a>h*.032)bodyEnd=Math.min(bodyEnd,(a+b)/2)
   }
 }
 return {w,h,boxes,gaps,vLines,hLines,rows,cols,bodyTop,bodyEnd,
   glyphs,count,col,row,vertical,marks,gray}
}

export function containsGraphic(layout,x,y){
 if(!layout)return false
 const {w,h,boxes}=layout
 return boxes.some(z=>x*w>=z.l-1&&x*w<=z.r+1&&y*h>=z.t-1&&y*h<=z.b+1)
}
export function createOcrImage(canvas,layout,vertical){
 const {w,h,boxes,bodyTop,bodyEnd,vLines}=layout
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 const W=canvas.width,H=canvas.height,im=ctx.getImageData(0,0,W,H),d=im.data
 const hist=new Uint32Array(256)
 const tile=Math.max(28,Math.round(Math.min(W,H)*.055))
 for(let y=0;y<H;y+=tile)for(let x=0;x<W;x+=tile){
   const x1=Math.min(W,x+tile),y1=Math.min(H,y+tile)
   hist.fill(0)
   for(let j=y;j<y1;j++)for(let i=x;i<x1;i++)hist[d[(j*W+i)*4+1]]++
   const target=(x1-x)*(y1-y)*.88
   let light=0,n=0
   while(light<255&&(n+=hist[light])<target)light++
   for(let j=y;j<y1;j++)for(let i=x;i<x1;i++){
     const p=(j*W+i)*4,v=(d[p]+d[p+1]*2+d[p+2])/4
     const val=255-Math.max(0,Math.max(light,122)-v-7)*(light<185?2.6:1.8)
     d[p]=d[p+1]=d[p+2]=val
   }
 }
 ctx.putImageData(im,0,0)
 ctx.save();ctx.scale(W/w,H/h)
 ctx.fillStyle='#fff'
 ctx.fillRect(0,0,w,Math.max(bodyTop,h*.022))
 ctx.fillRect(0,Math.min(bodyEnd,h*.964),w,h)
 ctx.fillRect(0,0,w*.013,h);ctx.fillRect(w*.987,0,w,h)
 for(const z of [...boxes,...(vertical?vLines:[])]){
   ctx.fillRect(z.l-2,z.t-2,z.r-z.l+5,z.b-z.t+5)
 }
 ctx.restore()
 return canvas
}

// For a long, uniformly typeset vertical page, start at the right.
// Cut only through an actual gutter in the cleaned high-resolution image.
// Mixed layouts and uncertain boundaries stay on the whole-page path.
export function firstColumns(canvas,layout){
 const {width:w,height:h}=canvas
 if(w>h||w<450||layout.glyphs<120||layout.boxes.some(b=>!b.margin))return 0
 const d=canvas.getContext('2d').getImageData(0,0,w,h).data
 const ink=new Uint16Array(w)
 for(let j=0;j<h;j++)for(let i=0;i<w;i++)if(d[(j*w+i)*4+1]<194)ink[i]++
 const bands=[]
 for(let x=w-1;x>=0;){
   if(ink[x]<h*.023){x--;continue}
   const r=x
   while(x>=0&&ink[x]>=h*.023)x--
   const width=r-x
   if(width>w*.105)return 0
   if(width>Math.max(7,w*.009))bands.push({l:x+1,r,width})
 }
 if(bands.length<7)return 0
 const typical=median(bands.map(b=>b.width))
 for(let n=2;n<=Math.min(4,bands.length-4);n++){
   const a=bands[n].r+1,b=bands[n-1].l
   if(b-a<4||a<w*.3||b>w*.93||b-a>typical*1.6)continue
   // Two slightly skewed columns may overlap in projection. They can
   // travel together as long as the cut itself is clear.
   if(bands.slice(0,n).some(t=>t.width<typical*.46||t.width>typical*3.1))continue
   let at=a
   for(let x=a+1;x<b-1;x++)if(ink[x]<ink[at])at=x
   if(ink[at]<=h*.002&&ink[at-1]<h*.01&&ink[at+1]<h*.01)return at
 }
 return 0
}

function looksTabular(rows,vertical){
 if(vertical)return new Set()
 const excluded=new Set()
 const candidates=rows.map((row,i)=>({row,i})).filter(r=>r.row.cells?.length>=2)
 for(const {row,i} of candidates){
   if(row.cells.length>=3&&row.cells.every(s=>s.length<24)&&!/[。!?]/.test(row.s))excluded.add(i)
   const nearby=candidates.filter(({row:r,i:j})=>j!==i&&Math.abs(j-i)<=2&&
     Math.abs(r.y-row.y)<.085&&Math.abs(r.starts[1]-row.starts[1])<.05)
   if(nearby.length&&[row,...nearby.map(r=>r.row)].every(s=>!/[。!?]/.test(s.s))&&
    (row.cells.some(c=>digits.test(c))||nearby.some(r=>r.row.cells.some(c=>digits.test(c)))||
    row.cells.every(s=>s.length<=15)&&nearby.length>=2)){
     excluded.add(i)
     for(const a of nearby)if(a.row.cells.every(s=>s.length<18))excluded.add(a.i)
   }
 }
 return excluded
}

// Decode text with marked content so tagged illustrations, notes and tables
// can be excluded without trying to infer them from the font or wording.
export function structureOf(tree){
 const omit=new Set(),body=new Set()
 function visit(n,skip=false,inBody=false){
   if(!n)return
   skip=skip||/^(Table|TH|TR|TD|TBody|TFoot|THead|Figure|Caption|Artifact|Formula|RT|RP)$/.test(n.role)
   inBody=inBody||/^(P|H[1-6]?|LI|Span)$/.test(n.role)
   if(n.id!=null){
     if(skip)omit.add(n.id)
     else if(inBody)body.add(n.id)
   }
   for(const child of n.children||[])visit(child,skip,inBody)
 }
 visit(tree)
 return {omit,body}
}

export function nativeRows(content,tree,view,lib,layout){
 const {omit,body}=structureOf(tree),stack=[],tokens=[]
 let hidden=0,excluded=0,kept=0
 const {width:w,height:h}=view
 for(const t of content.items){
   if(t.type==='beginMarkedContent'||t.type==='beginMarkedContentProps'){
     const tag={skip:omit.has(t.id)||/^(Artifact|Figure|Table|Caption|RT|RP)$/.test(t.tag),body:body.has(t.id)}
     stack.push(tag);if(tag.skip)hidden++
     continue
   }
   if(t.type==='endMarkedContent'){if(stack.pop()?.skip)hidden--;continue}
   if(!t.str?.trim())continue
   if(hidden){excluded+=t.str.length;continue}
   const m=lib.Util.transform(view.transform,t.transform)
   const vertical=t.dir==='ttb'||content.styles?.[t.fontName]?.vertical||Math.abs(m[1])>Math.abs(m[0])
   const size=Math.max(1,Math.hypot(m[2],m[3]),Math.hypot(m[0],m[1]))
   const length=vertical&&t.dir==='ttb'?t.height:t.width
   const x=m[4],y=m[5],s=normalize(t.str)
   if(!s||x<-.05*w||x>w*1.08||y<-.03*h||y>h*1.07)continue
   const mx=x+(vertical?0:length/2),my=y+(vertical?length/2:-size*.36)
   if((my>h*.956||my<h*.03)&&s.length<5)continue
   if(!stack.some(a=>a.body)&&containsGraphic(layout,mx/w,my/h)){excluded+=s.length;continue}
   tokens.push({x,y,size,s,length,vertical,br:t.hasEOL})
   kept+=s.length
 }
 const vertCount=tokens.filter(x=>x.vertical).reduce((n,t)=>n+t.s.length,0)
 const vertical=vertCount>kept*.48 ||!!(layout?.vertical&&tokens.length>12&&
   tokens.filter(t=>t.s.length===1).length>tokens.length*.85)
 const primary=vertical?'x':'y',inline=vertical?'y':'x'
 const mid=median(tokens.map(x=>x.size))||12
 const groups=[]
 for(const token of tokens){
   // Japanese vertical PDFs often position upright horizontal glyphs one by one.
   if(!vertical&&token.vertical&&token.s.length<=2&&!jp.test(token.s))continue
   if(token.size<mid*.60&&/^[ぁ-んァ-ヶー]+$/.test(token.s))continue
   const last=groups.at(-1)
   let group
   if(vertical&&last&&Math.abs(last.end-token[primary])<mid*.55&&
     token[inline]>=last.chars.at(-1)[inline]-mid*.35)group=last
   if(!group)group=groups.find(g=>Math.abs(g.base-token[primary])<mid*(vertical?.46:.40)&&
     (!vertical||Math.abs(g.end-token[primary])<mid*.75))
   if(!group){
     group={base:token[primary],chars:[]}
     groups.push(group)
   }
   group.end=token[primary];group.chars.push(token)
 }
 groups.sort((a,b)=>(vertical?-1:1)*(a.base-b.base))
 const rows=groups.map(g=>{
   const chars=g.chars.sort((a,b)=>a[inline]-b[inline])
   let cells=[],starts=[],end=-Infinity
   for(const c of chars){
     const gap=c[inline]-end
     if(!cells.length||gap>Math.max(mid*1.55,w*.033)){
       cells.push('');starts.push(c[inline]/(vertical?h:w))
     }else if(gap>mid*.12&&/[A-Za-z]$/.test(cells.at(-1))&&/^[A-Za-z]/.test(c.s))cells[cells.length-1]+=' '
     cells[cells.length-1]+=c.s
     end=c[inline]+c.length
   }
   const s=normalize(cells.join(' '))
   return {s,start:chars[0][inline],x:chars[0].x/w,y:chars[0].y/h,
    size:median(chars.map(c=>c.size)),cells,starts,heading:median(chars.map(c=>c.size))>mid*1.3}
 })
 const remove=looksTabular(rows,vertical)
 const out=[]
 for(const [i,r] of rows.entries()){
   if(remove.has(i)||isLabel(r.s)||caption.test(r.s)||/^[\s\d,.%+-]+$/.test(r.s)||
     (r.s.length<3&&!jp.test(r.s))||r.s.length===1&&(!jp.test(r.s)||r.y>.89))continue
   if(!vertical&&(r.y<.05||r.y>.956)&&r.s.length<26&&!r.heading&&layout?.glyphs>80)continue
   if(!vertical&&out.length&&(r.y-out.at(-1).y)*h>mid*1.9)r.breakBefore=true
   out.push(r)
 }
 return {text:joinLines(out),vertical,excluded,kept,rows:out}
}

export function recognized(data,vertical,layout,width,height){
 const rows=[]
 for(const block of data.blocks||[])for(const p of block.paragraphs||[])for(const line of p.lines||[]){
   const {x0,y0,x1,y1}=line.bbox
   let s=normalize(line.enhanced||line.text).replace(/[|_~^]+/g,'')
   const words=line.words||[]
   if(line.confidence<40||!s||s.length<2||caption.test(s))continue
   // Low-confidence glyphs are only discarded in isolated runs of
   // non-Japanese noise. Preserve punctuation and short kana particles.
   if(words.length){
     let cells=[],starts=[],end=-Infinity
     const typical=median(words.map(x=>x.bbox.y1-x.bbox.y0))||12
     for(const word of words){
       const str=normalize(word.text)
       if(!str||word.confidence<24&&!/[\p{L}。、「」『』?!]/u.test(str))continue
       const lo=vertical?word.bbox.y0:word.bbox.x0,hi=vertical?word.bbox.y1:word.bbox.x1
       if(vertical&&word.bbox.y0<height*.067&&word.bbox.y1<height*.10&&y1>height*.29)continue
       if(lo-end>Math.max(typical*1.6,width*.03)){cells.push('');starts.push(lo/width)}
       if(!cells.length)cells.push('')
       cells[cells.length-1]+=str;end=hi
     }
     s=line.enhanced||normalize(cells.join(' ')).replace(/[|_~^]+/g,'')
     if(!prose(s)||caption.test(s))continue
     if(!vertical&&cells.length>=3&&!/[。!?]/.test(s))continue
     rows.push({s,cells,starts,x:x0/width,y:y0/height,confidence:line.confidence,
       extent:vertical?(x1-x0)/width:(y1-y0)/height})
   }else if(prose(s))rows.push({s,x:x0/width,y:y0/height,confidence:line.confidence})
 }
 if(!data.blocks?.length){
   for(const raw of data.text.split('\n')){
     const s=normalize(raw)
     if(prose(s)&&!caption.test(s))rows.push({s})
   }
 }
 const remove=looksTabular(rows,vertical)
 const filtered=rows.filter((r,i)=>!remove.has(i)&&
   !(r.s.length<5&&(r.confidence<72||r.y>.86||r.y<.058))&&
   !(r.confidence<62&&!/[ぁ-ん]{2,}/.test(r.s))&&
   !containsGraphic(layout,r.x,r.y))
 const typical=median(filtered.map(r=>r.extent))||0
 for(const [i,row] of filtered.entries()){
   row.heading=typical&&row.extent>typical*1.7&&row.s.length<25
   if(i&&!vertical&&row.y-filtered[i-1].y>typical*2.3)row.breakBefore=true
 }
 const text=joinLines(filtered)
 return {text,vertical,review:filtered.filter(r=>r.confidence<78).length,confidence:Math.round(median(filtered.map(r=>r.confidence))||data.confidence||0),rows:filtered}
}
