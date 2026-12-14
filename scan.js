// Offline paper detection, colour preservation and Japanese OCR.
const Scan=(()=>{
 const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
 const clamp=(x,limit=1)=>Math.min(limit,Math.max(0,x))
 const mid=a=>a.slice().sort((a,b)=>a-b)[a.length>>1]
 const curve=(a,b,c,t)=>a*(1-t)*(1-2*t)+4*b*t*(1-t)+c*t*(2*t-1)
 function sample(image,angle=0,limit=Infinity){
  const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height
  const k=Math.min(1,limit/Math.max(iw,ih)),w=Math.max(1,Math.round(iw*k)),h=Math.max(1,Math.round(ih*k))
  const c=angle%180?canvas(h,w):canvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true})
  if(!ctx){c.width=c.height=0;throw Error("canvas")}
  ctx.translate(c.width/2,c.height/2);ctx.rotate(angle*Math.PI/180)
  ctx.fillStyle='white';ctx.fillRect(-w/2,-h/2,w,h)
  try{ctx.drawImage(image,-w/2,-h/2,w,h)}catch(e){c.width=c.height=0;throw e}
  ctx.resetTransform()
  return c
 }
 const pixels=c=>c.getContext('2d').getImageData(0,0,c.width,c.height)
 function rectangle(cut=.5){
  return [0,.5,1].map(y=>[0,cut/2,cut,(1+cut)/2,1].map(x=>[x,y]))
 }
 // A tilted, dark binding may exceed the live camera's stricter slope limit.
 function crease(g,w,h){
  let best=0,result
  for(let k=-9;k<=9;k++){
   const slope=k*.02
   for(let x=Math.round(.39*w);x<w*.61;x++){
    let total=0,n=0
    for(let j=-10;j<=10;j++){
     const y=Math.round(h*(.5+j*.027)),p=y*w+Math.round(x+(y-h/2)*slope)
     const d=Math.min(g[p-8],g[p+8])-g[p]
     if(d>18){total+=Math.min(115,d);n++}
    }
    const rank=total*(1-Math.abs(.5-x/w))
    if(n>=16&&rank>best){best=rank;result={x,slope}}
   }
  }
  return result
 }
 // A still may be an already divided PDF page with the gutter flush
 // against one edge. Fit only transitions supported by many scan lines.
 function paperFrame(g,w,h,mask,fold,rgb){
  const index=(x,y)=>Math.round(y)*w+Math.round(clamp(x,w-1))
  const shade=k=>g[k]<134||rgb[k*4]-rgb[k*4+2]>53||mask[k]
  // Find the brightest sustained band of paper in each half, even if
  // the photographer placed a single page far from the image centre.
  function side(right){
   const hits=[],s=right?1:-1
   for(let k=-12;k<=12;k++){
    const y=Math.round(h*(.5+k*.022))
    const start=fold?fold.x+s*.13*w:w*(right ? .36 : .64)
    let run=0,bright=0
    for(let x=Math.round(start);x>=0&&x<w;x+=s){
     let light=0
     for(let j=-4;j<=4;j++){
      const i=index(x,y+j)
      if(!shade(i)&&g[i]>153)light++
     }
     if(light>=5){bright++;run=0}
     else if(++run>=Math.max(3,w*.017)&&bright>w*.068){
      hits.push([x-s*run,y]);break
     }
    }
   }
   if(hits.length<14)return null
   const slope=mid(hits.flatMap(([x,y],i)=>hits.slice(i+6).map(([a,b])=>(a-x)/(b-y))))
   const x=mid(hits.map(([a,b])=>a-slope*(b-h/2)))
   if(Math.abs(slope)>.27||hits.filter(([a,b])=>Math.abs(a-x-slope*(b-h/2))<w*.035).length<13)return null
   return y=>clamp(x+slope*(y-h/2)+(right?1:-1),w-1)
  }

  const l=side(false),r=side(true)
  if(!l&&!r)return null
  const left=l||(()=>0),right=r||(()=>w-1)
  const width=right(h/2)-left(h/2)
  if(width<w*(fold ? .52 : .36)||width>w*.96)return null
  const center=y=>fold?fold.x+(y-h/2)*fold.slope:(left(y)+right(y))/2
  function xAt(j,y){
   const a=left(y),b=right(y),m=center(y)
   return j<2?a+(m-a)*j/2:m+(b-m)*(j-2)/2
  }
  const bounds=[]
  for(let j=0;j<5;j++){
   const pair=[]
   for(const b of [false,true]){
    const hits=[]
    for(let k=-10;k<=10;k++){
     let u=Math.max(.13,Math.min(3.87,j+k*.028))
     if(fold&&j===2)u+=(k<0?-.085:.085)
     let run=0
     for(let y=b?h-1:0;y>=0&&y<h;y+=b?-1:1){
      const p=index(xAt(u,y),y)
      if(!shade(p))run++
      else run=0
      if(run>=4){
       const edge=b?y+3:y-3
       if(b&&edge<h*.79)break
       if(!b&&edge>h*.27)break
       hits.push(edge);break
      }
     }
    }
    hits.sort((a,b)=>a-b)
    const end=b?h-1:0
    pair.push(hits.length>=10?hits[Math.floor(hits.length*(b ? .72 : .28))]:end)
   }
   bounds.push(pair)
  }
  // A retaining tab cannot define the lower edge. Bias the estimate
  // towards the outside of the page and reject inward outliers.
  for(let j=0;j<5;j++){
   const bottom=mid(bounds.map(a=>a[1]))
   if(bounds[j][1]<bottom-.035*h)bounds[j][1]=bottom
   if(!fold&&bounds[j][0]>h*.14)bounds[j][0]=0
  }
  if(!fold&&width<w*.39&&(!l||!r))return null
  const mesh=rectangle()
  for(let j=0;j<5;j++)for(let row=0;row<3;row++){
   const [top,bot]=bounds[j],y=clamp((top-1.5)+(bot-top+3)*row/2,h)
   mesh[row][j]=[clamp(xAt(j,y)/w),clamp(y/h)]
  }
  return mesh
 }

 function geometry(image,live){
  const c=sample(image,0,256),w=c.width,h=c.height,stand=new Uint8Array(w*h)
  const g=luminance(c.getContext('2d'),w,h,stand)
  const rgb=pixels(c).data; c.width=c.height=0
  const result=w>=64&&h>=64?inspectSpread(g,w,h,stand):{}
  const box=live?.box||result.box
  const spine=live?.spine||result.spine
  const trough=w>=120&&w>h?crease(g,w,h):null
  const fold=box?spine:trough||spine
  const split=!!(live||box||trough||(spine&&w>h*1.06))
  const cut=fold?fold.x/w:.5,mesh=rectangle(cut)
  if(!box&&w>80&&h>80){
   const fit=paperFrame(g,w,h,stand,split?fold:null,rgb)
   if(fit)return {split,mesh:fit,cut:fit[1][2][0]}
  }
  if(!split||!fold)return {split,mesh:rectangle(),cut:.5}
  const seam=y=>fold.x+(y-h/2)*fold.slope
  for(let j=0;j<3;j++)mesh[j][2][0]=seam(h*j/2)/w
  const edges=[0,w-1]
  for(const side of [0,1]){
   const edge=box?(side?box.r:box.l):sideEdge(g,w,h,fold.x,side)
   if(edge!=null&&Math.abs(edge-fold.x)>.21*w)edges[side]=edge
  }
  // Only use paired side edges. Keep ambiguous margins for manual adjustment.
  const [l,r]=edges
  if(!box&&(!l||r===w-1||Math.abs((r+l)/2-fold.x)>.095*w))return {split,mesh,cut}
  const points=[[],[]]
  for(let side=0;side<2;side++){
   const start=side?r:l,dir=side?-1:1
   for(let i=-10;i<=10;i++){
    const y=Math.round(h*(.5+i*.026)),p=y*w+(side?w-1:0)
    const e=paperEdge(g,p,dir,Math.max(3,Math.ceil(.02*w)),Math.floor(w*.34))
    const x=side?w-1-e:e
    if(e!==null&&Math.abs(x-start)<w*.042)points[side].push([x,y])
   }
  }
  const slopes=points.map(a=>{
   if(a.length<8)return -fold.slope
   const first=a.slice(0,4),last=a.slice(-4)
   return (mid(last.map(p=>p[0]))-mid(first.map(p=>p[0])))/(last[2][1]-first[2][1])
  })
  const top=[],bottom=[]
  for(let j=0;j<5;j++){
   const x=j<2?l+(fold.x-l)*j/2:fold.x+(r-fold.x)*(j-2)/2
   const ys=[[],[]]
   for(let k=-5;k<=5;k++){
    const col=Math.round(x+(j===0?9:j===4?-9:0)+k)
    for(const b of [0,1]){
     const dir=b?-w:w,origin=(b?h-1:0)*w+col
     const d=paperEdge(g,origin,dir,2,Math.floor(.34*h))
     if(d!=null&&g[origin+d*dir+2*dir]>135)ys[b].push(b?h-1-d:d)
    }
   }
   top.push(ys[0].length>=5?mid(ys[0]):null)
   bottom.push(ys[1].length>=5?mid(ys[1]):null)
  }
  for(let j=0;j<5;j++){
   const edge=(vals,b)=>{
    const outer=b?(box?.b??h):(box?.t??0),y=vals[j]
    if(y===null||!box)return outer
    return Math.abs(y-outer)<.11*h?y:outer
   }
   const a=clamp(edge(top,0)-1.5,h),b=clamp(edge(bottom,1)+1.5,h)
   for(let row=0;row<3;row++){
    const y=a+(b-a)*row/2
    const x0=l-1.5+slopes[0]*(y-h*.5),x1=r+1.5+slopes[1]*(y-h*.5)
    const x=j<2?x0+(seam(y)-x0)*j/2:seam(y)+(x1-seam(y))*(j-2)/2
    mesh[row][j]=[clamp(x/w),y/h]
   }
  }
  return {split,mesh,cut}
 }
 function map(mesh,side){
  const cols=side===2?[0,2,4]:side===0?[0,1,2]:[2,3,4]
  return (u,v)=>{
   const channel=k=>{
    const row=j=>curve(mesh[j][cols[0]][k],mesh[j][cols[1]][k],mesh[j][cols[2]][k],u)
    return clamp(curve(row(0),row(1),row(2),v))
   }
   return [channel(0),channel(1)]
  }
 }
 function flatten(input,mesh,side,max=Infinity){
  const {width:w,height:h,data:d}=input,at=map(mesh,side)
  const length=(a,b)=>Math.hypot((a[0]-b[0])*w,(a[1]-b[1])*h)
  const width=length(at(0,.5),at(1,.5)),height=length(at(.5,0),at(.5,1))
  if(width<1||height<1)throw Error('枠の幅を広げてください')
  for(let j=0;j<10;j++)for(let i=0;i<10;i++){
   const a=at(i/10,j/10),b=at((i+1)/10,j/10),c=at(i/10,(j+1)/10)
   if((b[0]-a[0])*(c[1]-a[1])<(b[1]-a[1])*(c[0]-a[0]))throw Error('枠が重なっています')
  }
  const k=Math.min(1,max/Math.max(width,height)),W=Math.max(1,Math.round(width*k)),H=Math.max(1,Math.round(height*k))
  const out=canvas(W,H),ctx=out.getContext('2d',{willReadFrequently:true})
  if(!ctx){out.width=out.height=0;throw Error('canvas')}
  const im=ctx.createImageData(W,H)
  for(let y=0;y<H;y++){
   const v=(y+.5)/H,a=at(0,v),b=at(.5,v),c=at(1,v)
   for(let x=0;x<W;x++){
    const u=(x+.5)/W
    const X=clamp(curve(a[0],b[0],c[0],u)*w-.5,w-1),Y=clamp(curve(a[1],b[1],c[1],u)*h-.5,h-1)
    const ix=X|0,iy=Y|0,f=X-ix,g=Y-iy
    const i=(iy*w+ix)*4,o=(y*W+x)*4,dx=ix<w-1?4:0,dy=iy<h-1?w*4:0
    for(let z=0;z<3;z++){
     const p=i+z,q=p+dy
     im.data[o+z]=(d[p]*(1-f)+d[p+dx]*f)*(1-g)+(d[q]*(1-f)+d[q+dx]*f)*g
    }
    im.data[o+3]=255
   }
  }
  ctx.putImageData(im,0,0)
  return out
 }

 // Estimate paper brightness on a coarse grid. Interpolate instead of
 // thresholding the full page, so small strokes keep antialiased edges.
 function lighting(im){
  const {width:w,height:h,data:d}=im
  const step=Math.max(12,Math.round(Math.max(w,h)/24)),nx=Math.ceil(w/step),ny=Math.ceil(h/step)
  const table=new Float32Array(nx*ny),hist=new Uint32Array(256)
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
   hist.fill(0);let count=0
   for(let y=j*step;y<Math.min(h,(j+1)*step);y+=2)for(let x=i*step;x<Math.min(w,(i+1)*step);x+=2){
    hist[d[(y*w+x)*4+1]]++;count++
   }
   let a=0,m=0
   while(m<255&&(a+=hist[m])<count*.86)m++
   table[j*nx+i]=Math.max(96,m)
  }
  return (x,y)=>{
   const a=clamp(x/step-.5,nx-1),b=clamp(y/step-.5,ny-1),u=a%1,v=b%1
   const i=(b|0)*nx+(a|0),j=Math.min(i+nx,table.length-1)
   return (1-v)*((1-u)*table[i]+u*table[Math.min(i+1,table.length-1)])+v*((1-u)*table[j]+u*table[Math.min(j+1,table.length-1)])
  }
 }
 function classify(c){
  const mini=sample(c,0,512),im=pixels(mini),{width:w,height:h,data:d}=im
  mini.width=mini.height=0
  const white=lighting(im),sx=new Uint32Array(w),sy=new Uint32Array(h)
  const mask=new Uint8Array(w*h),padX=Math.round(w*.035),padY=Math.round(h*.04)
  // Ignore a narrow blue tab rising from the bottom only during classification.
  const tab=new Uint32Array(w).fill(h)
  for(let x=0;x<w;x++){
   let y=h-1
   while(y>=0){
    const k=4*(y*w+x)
    if(d[k+2]<=d[k]+17||d[k+2]<=d[k+1]+11)break
    y--
   }
   if(y+1<h*.945)tab[x]=y+1
  }
  const xs=Array.from(tab.keys()).filter(x=>tab[x]<h)
  const span=xs.at(-1)-xs[0]+1
  if(!(span>=w*.02&&span<=w*.11&&xs.length>=span*.9&&
       xs[0]>w*.1&&xs.at(-1)<w*.9&&Math.min(...tab)>=h*.82))tab.fill(h)
  else {
   // Include the shadow adjacent to the plastic.
   const pad=Math.ceil(.02*w)
   tab.fill(Math.min(...tab)-Math.ceil(.01*h),xs[0]-pad,xs.at(-1)+pad+1)
  }
  let ink=0,color=0,flat=0,dense=0,rules=0
  for(let y=padY;y<h-padY;y++)for(let x=padX;x<w-padX;x++){
   if(y>=tab[x])continue
   const p=y*w+x,k=p*4,r=d[k],g=d[k+1],b=d[k+2],gray=(r+2*g+b)/4
   const base=white(x,y)
   if(Math.max(r,g,b)-Math.min(r,g,b)>45&&gray<235)color++
   if(base<144)flat++
   if(gray<base-26){
    mask[p]=1;sx[x]++;sy[y]++;ink++
   }
  }
  const energy=arr=>arr.reduce((sum,n)=>sum+n*n,0)*arr.length/Math.max(1,ink*ink)
  const col=energy(sx),row=energy(sy),vertical=col>row
  // Separate characters from drawings, line charts, halftones and shaded panels.
  const queue=new Int32Array(w*h)
  let glyphs=0,large=0
  for(let p=0;p<mask.length;p++)if(mask[p]){
   let n=1,x0=w,x1=0,y0=h,y1=0
   queue[0]=p;mask[p]=0
   for(let i=0;i<n;i++){
    const a=queue[i],x=a%w,y=(a/w)|0
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)
    for(const q of [a+1,a-1,a+w,a-w])if(mask[q]){mask[q]=0;queue[n++]=q}
   }
   const dx=x1-x0+1,dy=y1-y0+1
   if(n>=5&&dx<42&&dy<42)glyphs++
   if(n>500&&dx>22&&dy>22)large+=n
   if((dx>w*.24||dy>h*.22)&&x0>w*.055&&x1<w*.945&&y0>h*.055&&y1<h*.945)rules++
   if(n>360&&n/(dx*dy)>.59)dense+=n
  }
  const size=w*h
  const regular=glyphs>size*.0025 && Math.max(row,col)>1.48
  const text=ink>size*.007&&ink<size*.29&&glyphs>=28&&color<size*(regular ? .009 : .002)&&flat<size*.025&&
   !rules&&large<size*(regular ? .011 : .004)&&dense<size*(regular ? .009 : .003)&&Math.max(row,col)>1.42
  return {type:text?'text':'color',vertical}
 }
 function enhance(c){
  const im=pixels(c),{width:w,height:h,data:d}=im,white=lighting(im)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,v=(d[i]+2*d[i+1]+d[i+2])/4
   const value=255-Math.max(0,white(x,y)-v-7)*1.85
   d[i]=d[i+1]=d[i+2]=value
  }
  c.getContext('2d').putImageData(im,0,0)
 }
 function analyze(c,mesh){
  const input=pixels(c)
  return [0,1,2].map(side=>{
   const out=flatten(input,mesh,side,512)
   try{return classify(out)}finally{out.width=out.height=0}
  })
 }
 function initial(image,live,angle=0,preview=false){
  const c=sample(image,angle,1050)
  const {mesh,split,cut}=geometry(c,live)
  // The list and editor only need the analysis image. Keep full JPEGs compressed.
  let thumbnail='',stats
  if(preview&&Math.max(image.width,image.height)>1050){
   try{thumbnail=c.toDataURL('image/jpeg',.88)}catch{}
   if(thumbnail==='data:,')thumbnail=''
  }
  try{stats=analyze(c,mesh)}catch{
   const full=rectangle(cut)
   mesh.splice(0,3,...full)
   stats=analyze(c,mesh)
  }finally{c.width=c.height=0}
  return {mesh,split,cut,stats,thumbnail,choices:['auto','auto','auto']}
 }
 function type(state,side){return state.choices[side]==='auto'?state.stats[side].type:state.choices[side]}
 const label=kind=>kind==='text'?'文字':'図・写真'
 function reader(){
  let worker,lang,disabled=false
  async function close(){try{await worker?.terminate()}catch{}finally{worker=null}}
  async function add(pdf,sheet,c,vertical,options){
   if(disabled)return false
   let timer
   const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),60000)})
   const wait=p=>Promise.race([p,timeout])
   try{
    const target=vertical?'jpn_vert':'jpn'
    if(!worker){
     worker=await wait(Tesseract.createWorker(target,1,{
      workerPath:new URL('ocr-worker.js',location.href).href,workerBlobURL:false,
      corePath:new URL('ocr-core.js',location.href).href,langPath:new URL('.',location.href).href,
      cacheMethod:'none',gzip:false,errorHandler:()=>{}
     }))
    }else if(lang!==target)await wait(worker.reinitialize(target))
    lang=target
    await wait(worker.setParameters({tessedit_pageseg_mode:vertical?'5':'6',user_defined_dpi:'250'}))
    const {data}=await wait(worker.recognize(c,{pdfTextOnly:true},{pdf:true,text:true}))
    if(!data.text.trim())return false
    const [layer]=await pdf.embedPdf(data.pdf,[0])
    sheet.drawPage(layer,options)
    return true
   }catch{disabled=true;await close();return false}finally{clearTimeout(timer)}
  }
  return {add,close}
 }
 return {initial,sample,pixels,map,rectangle,flatten,analyze,type,label,enhance,reader,classify}
})()




