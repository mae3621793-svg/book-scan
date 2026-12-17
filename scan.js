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
  const result=!live?.box&&w>=64&&h>=64?inspectSpread(g,w,h,stand):{}
  const box=live?.box||result.box
  const spine=live?.spine||result.spine
  const trough=!box&&w>=120&&w>h?crease(g,w,h):null
  const fold=box?spine:trough||spine
  const split=!!(live||box||trough||(spine&&w>h*1.06))
  const cut=fold?fold.x/w:.5,mesh=rectangle(cut)
  if(!split&&w<h*.96&&w>80)return {mesh:rectangle(),split:false,cut:.5}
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
  const slopes=box?.slopes||points.map(a=>{
   if(a.length<8)return -fold.slope
   const first=a.slice(0,4),last=a.slice(-4)
   return (mid(last.map(p=>p[0]))-mid(first.map(p=>p[0])))/(last[2][1]-first[2][1])
  })
  // Start from the full height of both leaves. The contour pass below
  // measures each leaf independently and handles the curved ends.
  const a=clamp((box?.t??0)-2,h),b=clamp((box?.b??h)+2,h)
  for(let row=0;row<3;row++){
   const y=a+(b-a)*row/2
   const x0=l-1.5+slopes[0]*(y-h*.5),x1=r+1.5+slopes[1]*(y-h*.5)
   for(let j=0;j<5;j++){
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
 function flatten(input,mesh,side,max=Infinity,profile=null){
  const {width:w,height:h,data:d}=input,at=map(mesh,side)
  const length=(a,b)=>Math.hypot((a[0]-b[0])*w,(a[1]-b[1])*h)
  let width=length(at(0,.5),at(1,.5)),height=length(at(.5,0),at(.5,1))
  if(width<1||height<1)throw Error('枠の幅を広げてください')
  for(let j=0;j<10;j++)for(let i=0;i<10;i++){
   const a=at(i/10,j/10),b=at((i+1)/10,j/10),c=at(i/10,(j+1)/10)
   if((b[0]-a[0])*(c[1]-a[1])<(b[1]-a[1])*(c[0]-a[0]))throw Error('枠が重なっています')
  }
  const fit=profile?.paper
  if(fit){
   width*=1-Paper.at(fit.l,.5)-Paper.at(fit.r,.5)
   height*=1-Paper.at(fit.t,.5)-Paper.at(fit.b,.5)
  }
  const k=Math.min(1,max/Math.max(width,height)),W=Math.max(1,Math.round(width*k)),H=Math.max(1,Math.round(height*k))
  const out=canvas(W,H),ctx=out.getContext('2d',{willReadFrequently:true})
  if(!ctx){out.width=out.height=0;throw Error('canvas')}
  const im=ctx.createImageData(W,H)
  const top=new Float32Array(W),bottom=new Float32Array(W)
  if(fit)for(let x=0;x<W;x++){
   top[x]=Paper.at(fit.t,(x+.5)/W)
   bottom[x]=1-Paper.at(fit.b,(x+.5)/W)
  }
  const cols=side===2?[0,2,4]:side===0?[0,1,2]:[2,3,4]
  const point=(u,v,k)=>{
   return curve(curve(mesh[0][cols[0]][k],mesh[0][cols[1]][k],mesh[0][cols[2]][k],u),
    curve(mesh[1][cols[0]][k],mesh[1][cols[1]][k],mesh[1][cols[2]][k],u),
    curve(mesh[2][cols[0]][k],mesh[2][cols[1]][k],mesh[2][cols[2]][k],u),v)
  }
  for(let y=0;y<H;y++){
   const v=(y+.5)/H,a=at(0,v),b=at(.5,v),c=at(1,v)
   for(let x=0;x<W;x++){
    const u=(x+.5)/W
    let X,Y
    if(fit){
     const t=top[x]+v*(bottom[x]-top[x])
     if(t<0||t>1){
      const o=(y*W+x)*4
      im.data.fill(255,o,o+4)
      continue
     }
     const l=fit.l[0]+t*(fit.l[1]-fit.l[0]),r=fit.r[0]+t*(fit.r[1]-fit.r[0])
     const offset=fit.skew
      ? (v-.5)*(fit.skew[0]+clamp((u-.27)/.46)*(fit.skew[1]-fit.skew[0]))
      : 0
     if(u+offset<0||u+offset>1){
      const o=(y*W+x)*4
      im.data.fill(255,o,o+4)
      continue
     }
     const s=l+(u+offset)*(1-l-r)
     X=point(s,t,0);Y=point(s,t,1)
    }else{
     X=curve(a[0],b[0],c[0],u);Y=curve(a[1],b[1],c[1],u)
    }
    X=clamp(X*w-.5,w-1);Y=clamp(Y*h-.5,h-1)
    const ix=X|0,iy=Y|0,f=X-ix,g=Y-iy
    const i=(iy*w+ix)*4,o=(y*W+x)*4,dx=ix<w-1?4:0,dy=iy<h-1?w*4:0
    for(let z=0;z<3;z++){
     const p=i+z,q=p+dy
     im.data[o+z]=(d[p]*(1-f)+d[p+dx]*f)*(1-g)+(d[q]*(1-f)+d[q+dx]*f)*g
    }
    im.data[o+3]=255
   }
  }
  if(fit)Paper.finish(im,profile)
  ctx.putImageData(im,0,0)
  const slope=fit?.slope
  if(Math.abs(slope)>.005){
   const aligned=document.createElement('canvas')
   aligned.width=W
   aligned.height=H+Math.ceil(Math.abs(slope)*W)
   const g=aligned.getContext('2d')
   g.fillStyle='white';g.fillRect(0,0,W,aligned.height)
   g.setTransform(1,-slope,0,1,0,Math.max(0,slope*W))
   g.drawImage(out,0,0)
   out.width=out.height=0
   return aligned
  }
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

// Measure the residual shape of a single page in its own coordinate system.
const Paper=(()=>{
 const clip=(x,a,b)=>Math.min(b,Math.max(a,x))
 const med=a=>a.sort((x,y)=>x-y)[a.length>>1]
 const lerp=(a,b,t)=>a+t*(b-a)
 function at(a,t){
  const k=clip(t,0,1)*(a.length-1),i=Math.floor(k)
  return lerp(a[i],a[Math.min(i+1,a.length-1)],k-i)
 }
 function line(pts,sep=.15){
  const slopes=[]
  for(const [x,y] of pts)for(const [a,b] of pts)if(a-x>sep)slopes.push((b-y)/(a-x))
  const m=med(slopes)||0,c=med(pts.map(([x,y])=>y-m*x))||0
  return t=>m*t+c
 }
 function fit({width:w,height:h,data:d}){
  if(w<90||h<130||w>h*.96)return null
  let colored=0,white=0
  for(let y=0;y<h;y+=5)for(let x=0;x<w;x+=5){
   const i=4*(y*w+x)
   if(Math.abs(d[i]-d[i+2])>6)colored++
   if(d[i+1]>155)white++
  }
  if(white*25<w*h*.44)return null
  const gray=colored*25<w*h*.012
  const lum=new Uint8Array(w*h),paper=new Uint8Array(w*h)
  for(let k=0;k<w*h;k++){
   const i=k*4,r=d[i],g=d[i+1],b=d[i+2]
   lum[k]=(r+2*g+b)>>2
   paper[k]=gray?g>=244:g>143&&Math.abs(r-b)<38&&r-g<21&&b-g<15
  }
  // Require a vertical boundary to persist through several bands, so
  // thumbs, book corners, and individual printed characters cannot set it.
  function side(right){
   const pts=[]
   for(let k=0;k<15;k++){
    const t=.15+k*.05,cy=Math.round(t*h)
    let depth=0,run=0
    for(let a=0;a<w*.21;a++){
     const x=right?w-1-a:a
     let count=0
     for(let j=-10;j<=10;j++)count+=paper[(cy+Math.round(j*h*.004))*w+x]
     if(count>=12){
      if(++run>=(depth? w*(gray ? .072 : .036) : w*.01))break
     }else {depth=a+1;run=0}
    }
    if(depth<w*.202)pts.push([t,depth])
   }
   if(pts.length<8)return [0,0]
   const f=line(pts)
   if(Math.abs(f(1)-f(0))>w*.13||pts.filter(([t,x])=>Math.abs(f(t)-x)<w*.015).length<8)return [0,0]
   return [0,1].map(t=>clip((f(t)+(f(.5)>0?3:0))/w,0,.21))
  }
  const l=side(false),r=side(true)
  // The binding can show through as a narrow dark seam with another leaf
  // visible beyond it. Require a line through most of the height.
  function binding(right,ends){
   if(Math.max(...ends)>.02)return
   const pts=[]
   for(let i=1;i<30;i++){
    const y=i/30,base=Math.floor(y*h)*w+(right?w-1:0),s=right?-1:1
    let peak=0,pos
    for(let j=0;j<w*.05;j++){
     const p=base+s*j
     const contrast=lum[p+s*5]-lum[p]
     if(lum[p]<(gray?180:162)&&contrast>peak&&contrast>13){peak=contrast;pos=j}
    }
    if(peak)pts.push([y,pos])
   }
   if(pts.length<14)return
   const f=line(pts)
   const support=pts.filter(([t,x])=>Math.abs(f(t)-x)<w*.009)
   if(support.length<14||support.at(-1)[0]-support[0][0]<.46)return
   for(let i=0;i<2;i++)ends[i]=clip((f(i)+1)/w,ends[i],.064)
  }
  binding(false,l);binding(true,r)
  function edge(bottom){
   const a=[],n=64
   for(let j=0;j<=n;j++){
    const v=+bottom,u=clip(j/n,.025,.975),x=Math.round((w-1)*lerp(l[v],1-r[v],u))
    let run=0,depth=0,dark=0,hit=0
    for(let t=0;t<h*.205;t++){
     const idx=(bottom?h-1-t:t)*w+x
     let clean=0,shade=0
     for(let k=-2;k<=2;k++){clean+=paper[idx+k];shade+=lum[idx+k]}
     if(clean>=3)run++
     else run=0
     if(shade<5*171)dark++
     else dark=0
     if(dark>=3||(!gray&&t===0&&clean<=1))hit=1
     if(hit&&run>=5){depth=t-4;break}
     if(!hit&&(!gray||!bottom)&&t>=5)break
    }
    a.push(depth)
   }
   // A clipped edge can end at the frame. Follow its supported segment,
   // ignoring isolated intrusions from hands or graphics near the margin.
   const spans=[]
   let start=0
   for(let i=1;i<=n+1;i++){
    if(i>n||!a[i]||!a[i-1]||Math.abs(a[i]-a[i-1])>h*.023){
     if(i-start>=5)spans.push([start,i-1])
     start=i
    }
   }
   const [lo,hi]=spans.sort((u,v)=>(v[1]-v[0])-(u[1]-u[0]))[0]||[0,0]
   if(hi-lo>=n*.36){
    if(lo>5&&a[lo]<h*.025&&a[lo+5]>a[lo]+h*.006)a.fill(0,0,lo)
    if(hi<n-5&&a[hi]<h*.025&&a[hi-5]>a[hi]+h*.006)a.fill(0,hi+1)
   }
   const count=a.filter(x=>x>0).length
   // On existing white scans a sparse last row of print is not a page edge.
   if(gray&&bottom&&hi-lo<n*.28)return Array(n+1).fill(0)
   if(count<.32*n||gray&&Math.max(...a)-Math.min(...a.filter(Boolean))<h*.008&&med(a.slice())>h*.048)return Array(n+1).fill(0)
   // Smooth a dense trace instead of forcing both leaves through one parabola.
   const pts=a.map((y,i)=>[i/n,y]).filter(([x,y])=>y>0&&x>.03&&x<.97)
   const b=[]
   for(let i=0;i<=n;i++){
    const t=i/n
    let near=pts.filter(([x])=>Math.abs(x-t)<.072)
    if(near.length<5)near=pts.slice().sort(([x],[y])=>Math.abs(x-t)-Math.abs(y-t)).slice(0,7)
    const f=line(near,.04)
    let value=med(near.map(([x,y])=>y+(t-x)*clip((f(1)-f(0)),-.55*h,.55*h)))
    if(a[i]&&Math.abs(a[i]-value)<.009*h)value=Math.max(value,a[i])
    b.push(clip(value,-.09*h,.20*h))
   }
   return b.map((v,i)=>{
    const x=(b[Math.max(0,i-1)]+v*2+b[Math.min(n,i+1)])/4
    return (x+3)/h
   })
  }
  const t=edge(false),b=edge(true)
  return {l,r,t,b,gray,manual:!t.some(Boolean)&&!b.some(Boolean)&&!l.some(Boolean)&&!r.some(Boolean)}
 }
 function blank(gray){return {manual:true,l:[0,0],r:[0,0],t:[0,0],b:[0,0],gray}}
 // In a nearly empty margin thin stacks of underlying leaves leave a
 // persistent shadow. Keep the margin if it contains dark print.
 function stack(im,right,gray){
  const {width:w,height:h,data:d}=im
  const band=Math.floor(w*.115),hist=new Int32Array(band)
  let extra=0,print=0,bright=0
  for(let y=h*.063|0;y<h*.57;y++){
   const p=(y*w+(right?w-1:0))*4+1,step=right?-4:4
   const base=d[p+step*band]
   if(base>155)bright++
   for(let x=0;x<band;x++){
    const v=d[p+step*x]
    if(v<(gray?240:base-10))hist[x]++
    if(v<(gray?155:Math.max(base-56,142)))print++
   }
  }
  for(let j=0;j<band;j++)if(hist[j]>h*.054)extra=j+1
  if(bright<h*.38||print>w*h*.0018||extra>w*.10||extra<w*.01)return 0
  return Math.min(extra/w+.01,.098)
 }
 // Maximize the alignment of narrow strokes over many lines. Work on
 // two halves independently to correct the fan shape of vertical type.
 function columns(im){
  const {data:d,width:w,height:h}=im
  const shifts=[]
  for(const center of [.27,.73]){
   const marks=[]
   for(let y=Math.round(h*.115);y<h*.81;y+=2){
    for(let x=Math.floor(w*(center-.22));x<w*(center+.22);x++){
     const k=4*(y*w+x)+1
     if(d[k]<211&&Math.max(d[k-12],d[k+12])>d[k]+28)marks.push([x,y/h-.5])
    }
   }
   if(marks.length<w*1.7){shifts.push(null);continue}
   let best=0,offset=0,base=0
   const sum=new Float32Array(w)
   for(let i=-50;i<=50;i++){
    sum.fill(0)
    const shift=i*w*.002
    for(const [x,t] of marks){
     const u=x-t*shift,j=u|0
     sum[j]+=1-(u-j)
     sum[j+1]+=u-j
    }
    let energy=0
    for(let x=2;x<w-2;x++){
     const v=sum[x-2]+sum[x-1]+sum[x]+sum[x+1]+sum[x+2]
     energy+=v*v
    }
    if(i===0)base=energy
    if(energy>best){best=energy;offset=i*.002}
   }
   const score=best*w*.44/(25*marks.length**2)
   shifts.push(score>1.32&&best>base*1.012&&Math.abs(offset)<.1?offset:0)
  }
  const [left,right]=shifts
  if(left&&right&&Math.abs(left-right)>.066)return [0,0]
  return [left??right??0,right??left??0]
 }
 // Find compact intrusions connected to the left or right margin.
 // For previously binarized scans, the contour can have a white centre.
 // Track skin from the bottom edge as well as from the sides. A narrow
 // strip of white paper can separate a finger from the outer book edge.
 function bottomFinger({width:w,height:h,data:d},right){
  const limit=Math.round(w*.35),top=Math.round(h*.67)
  const rows=new Int32Array(h),starts=new Int32Array(h).fill(limit)
  const index=(x,y)=>4*(y*w+(right?w-1-x:x))
  let start=h,end=0,pixels=0
  for(let y=top;y<h;y++){
   let run=0
   for(let x=0;x<limit;x++){
    const i=index(x,y),r=d[i],g=d[i+1],b=d[i+2]
    // Ignore the golden book cover and neutral printed strokes.
    const skin=r>48&&r-g>17&&r-g<110&&r-b>11&&g-b<29&&g-b>-26&&g<211
    run=skin?run+1:0
    if(run>=3){
     starts[y]=Math.min(starts[y],x-run+1)
     rows[y]=x+1
     pixels++;start=Math.min(start,y);end=y
    }
   }
  }
  if(start<=top+2||end<h*.956||end-start<h*.038||pixels<w*h*.0009)return null
  const active=[],tips=[],bases=[]
  for(let y=start;y<=end;y++)if(rows[y]){
   active.push(rows[y])
   if(y<start+(end-start)*.36)tips.push(rows[y])
   if(y>start+(end-start)*.72)bases.push(starts[y])
  }
  if(!tips.length||!bases.length||active.length<(end-start)*.64||
     Math.max(...active)>limit-2||med(bases)>w*.16||med(tips)<w*.045)return null
  const widths=new Float32Array(h),from=new Float32Array(h).fill(1)
  const margin=Math.ceil(w*.014)
  // Follow the soft shadow on the paper up to a short run of white.
  for(let y=start;y<=end;y++)if(rows[y]){
   let edge=rows[y],blank=0
   for(let x=edge;x<Math.min(w*.36,rows[y]+w*.08);x++){
    if(d[index(x,y)+1]>212)blank++
    else blank=0
    if(blank>=3)break
    edge=x+1
   }
   const first=starts[y]<w*.08?0:Math.max(0,starts[y]-margin)
   for(let k=Math.max(0,y-margin);k<=Math.min(h-1,y+margin);k++){
    from[k]=Math.min(from[k],first/w)
    widths[k]=Math.max(widths[k],(edge+margin)/w)
   }
  }
  for(let y=end;y<h;y++){
   from[y]=from[end]
   widths[y]=widths[end]
  }
  return {right,widths,from}
 }

 function fingers({width:w,height:h,data:d},gray,stacks){
  const ranges=[]
  for(const right of [false,true]){
   const bottom=bottomFinger({width:w,height:h,data:d},right)
   if(bottom)ranges.push(bottom)
   const profileStack=stacks?.[+right]||0
   const m=Math.round(w*.24),mask=new Uint8Array(m*h),queue=new Int32Array(m*h)
   for(let y=0;y<h;y++)for(let x=0;x<m;x++){
    const i=(y*w+(right?w-1-x:x))*4,r=d[i],g=d[i+1],b=d[i+2]
    if(gray?g<238:r-g>16&&r-b>21&&g+12>b&&r>60&&r-g<112)mask[y*m+x]=1
   }
   for(let i=0;i<mask.length;i++)if(mask[i]){
    let count=1,left=m,depth=0,start=h,end=0,black=0
    queue[0]=i;mask[i]=0
    for(let j=0;j<count;j++){
     const p=queue[j],x=p%m,y=(p/m)|0
     depth=Math.max(depth,x);left=Math.min(left,x)
     start=Math.min(start,y);end=Math.max(end,y)
     if(d[(y*w+(right?w-1-x:x))*4+1]<60)black++
     for(let b=Math.max(0,y-2);b<=Math.min(h-1,y+2);b++){
      for(let a=Math.max(0,x-2);a<=Math.min(m-1,x+2);a++){
       const z=b*m+a
       if(mask[z]){mask[z]=0;queue[count++]=z}
      }
     }
    }
    const span=end-start
    if(left>w*(profileStack+.014)||depth<w*.029||depth>w*.195||span<h*.044||span>h*.31||
      span<depth*.54||count<(depth-left)*span*(gray ? .09 : .2)||black>count*.44)continue
    if(gray){
     if((start<h*.69&&black>count*.025)||left>w*(profileStack+.004)||span<depth*.60||count>depth*span*.92)continue
     let blank=0,n=0
     for(let y=start;y<=end;y+=3)for(let x=depth+2;x<depth+w*.04;x++){
      n++
      if(d[(y*w+(right?w-1-x:x))*4+1]>246)blank++
     }
     if(blank<n*.76)continue
    }
    const rows=new Uint16Array(h)
    for(let j=0;j<count;j++){
     const p=queue[j],y=(p/m)|0
     rows[y]=Math.max(rows[y],p%m+1)
    }
    // Include the soft shadow and nail outline without erasing the page number.
    const margin=Math.max(4,Math.ceil(w*.017))
    const widths=new Float32Array(h)
    for(let y=start;y<=end;y++)if(rows[y]){
     for(let k=Math.max(0,y-margin);k<=Math.min(h-1,y+margin);k++)
      widths[k]=Math.max(widths[k],(rows[y]+margin+Math.sqrt(margin**2-(k-y)**2))/w)
    }
    if(end>h*.92&&start>h*.68){
     for(let y=end;y<h;y++)widths[y]=Math.max(widths[y],widths[end],.068)
    }
    ranges.push({right,widths})
   }
  }
  return ranges
 }
 // Estimate local paper colour on nearly neutral pages. Exclude masked
 // margins and use the bright part of each cell, not the printed strokes.
 function balance({width:w,height:h,data:d},q){
  const nx=14,ny=20,grid=[],hist=new Int32Array(256)
  let count=0,neutral=0,bright=0
  for(let y=h*.08|0;y<h*.92;y+=4)for(let x=w*.09|0;x<w*.91;x+=4){
   const k=(y*w+x)*4
   count++
   if(Math.abs(d[k]-d[k+2])<31&&Math.abs(d[k]-d[k+1])<20)neutral++
   if(d[k+1]>155)bright++
  }
  if(neutral<count*.93||bright<count*.68||q.gray)return
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
   const x0=Math.floor(i*w/nx),x1=Math.floor((i+1)*w/nx)
   const y0=Math.floor(j*h/ny),y1=Math.floor((j+1)*h/ny)
   let n=0
   hist.fill(0)
   for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){
    const k=(y*w+x)*4,g=d[k+1]
    if(g>135&&g<254&&Math.abs(d[k]-d[k+2])<39&&Math.abs(d[k]-g)<18){hist[g]++;n++}
   }
   let value=0,s=0
   while(value<255&&(s+=hist[value])<n*.84)value++
   const rgb=[0,0,0]
   let num=0
   if(n>(x1-x0)*(y1-y0)*.06)for(let y=y0;y<y1;y+=2)for(let x=x0;x<x1;x+=2){
    const k=(y*w+x)*4
    if(Math.abs(d[k+1]-value)<=4&&Math.abs(d[k]-d[k+2])<39&&Math.abs(d[k]-d[k+1])<18){
     num++
     for(let a=0;a<3;a++)rgb[a]+=d[k+a]
    }
   }
   grid.push(num?rgb.map(v=>v/num):null)
  }
  const solid=grid.filter(Boolean)
  if(solid.length<nx*ny*.65)return
  for(let i=0;i<grid.length;i++)if(!grid[i]){
   const candidates=[]
   for(let r=1;r<=4&&!candidates.length;r++){
    for(let j=0;j<grid.length;j++)if(grid[j]&&Math.abs(j%nx-i%nx)+Math.abs((j/nx|0)-(i/nx|0))===r)candidates.push(grid[j])
   }
   grid[i]=candidates[0]||[255,255,255]
  }
  for(let y=0;y<h;y++){
   const b=clip(y*ny/h-.5,0,ny-1),t=b%1
   for(let x=0;x<w;x++){
    const a=clip(x*nx/w-.5,0,nx-1),s=a%1
    const i=(b|0)*nx+(a|0),j=b<ny-1?i+nx:i,dx=a<nx-1?1:0
    const k=(y*w+x)*4
    for(let z=0;z<3;z++){
     const v=lerp(lerp(grid[i][z],grid[i+dx][z],s),lerp(grid[j][z],grid[j+dx][z],s),t)
     d[k+z]=255-(255-d[k+z]*Math.min(1.62,260/v))*1.16
    }
   }
  }
 }
 function finish(im,profile){
  const {width:w,height:h,data:d}=im,q=profile.paper
  if(!q.manual){
   q.stacks??=[false,true].map(right=>stack(im,right,q.gray))
   for(const [right,value] of q.stacks.entries()){
    const n=Math.round(value*w)
    if(n)for(let y=0;y<h;y++)
     d.fill(255,(y*w+(right?w-n:0))*4,(y*w+(right?w:n))*4)
   }
  }
  if(profile.erase)q.ranges??=fingers(im,q.gray,q.stacks)
  if(!q.manual)balance(im,q)
  if(profile.erase){
   for(const {right,widths,from} of q.ranges){
    for(let y=0;y<h;y++){
     const v=(y+.5)/h,span=at(widths,v)
     if(!span)continue
     const n=Math.ceil((span+(q.skew?.[+right]||0)*(v-.5)*(right?1:-1))*w)
     if(n<=0)continue
     const first=from?Math.max(0,Math.floor((at(from,v)+(q.skew?.[+right]||0)*(v-.5)*(right?1:-1))*w)):0
     if(first<n)d.fill(255,(y*w+(right?w-n:first))*4,(y*w+(right?w-first:n))*4)
    }
   }
  }

  if(!q.manual){
   // A narrow remnant at the frame is safe to clear only on an otherwise
   // blank run of paper. Preserve edge-to-edge artwork and printed lines.
   for(const right of [false,true]){
    const step=right?-4:4,pad=Math.ceil(w*.014),limit=Math.ceil(w*.042)
    for(let y=0;y<h;y++){
     const p=4*(y*w+(right?w-1:0))
     let light=0
     for(let x=pad;x<limit;x++)if(d[p+step*x+1]>244)light++
     if(light>(limit-pad)*.94)for(let x=0;x<pad;x++){
      const k=p+step*x
      d[k]=d[k+1]=d[k+2]=255
     }
    }
   }
   // Remove the last few pixels of the corner shadow, never the body.
   const dx=Math.ceil(w*.032),dy=Math.ceil(h*.021)
   for(let y=0;y<h;y++)if(y<dy||y>=h-dy){
    d.fill(255,y*w*4,(y*w+dx)*4)
    d.fill(255,((y+1)*w-dx)*4,(y+1)*w*4)
   }
  }
 }

 // A box or table can still lean after the vertical text is aligned.
 // Require two widely spaced, long parallel edges to avoid tilting photos.
 function rules({width:w,height:h,data:d}){
  const edges=[]
  for(let y=5;y<h-5;y++)for(let x=4;x<w-4;x+=2){
   const p=(y*w+x)*4+1
   if(d[p]<175&&d[p-4*w]-d[p]>45)edges.push([x,y])
  }
  if(edges.length<w*.38||edges.length>w*h*.055)return 0
  const hist=new Uint16Array(h+2*w),lines=[]
  for(let i=-32;i<=32;i++){
   const slope=i*.004
   hist.fill(0)
   for(const [x,y] of edges)hist[w+Math.round(y-slope*x)]++
   for(let j=w*.8|0;j<h+1.2*w;j++){
    const count=hist[j-1]+hist[j]+hist[j+1]
    if(count>w*.19)lines.push({slope,count,j})
   }
  }
  lines.sort((a,b)=>b.count-a.count)
  for(const a of lines){
   const b=lines.find(b=>Math.abs(a.j-b.j)>h*.10&&Math.abs(a.slope-b.slope)<.017)
   if(b)return (a.slope+b.slope)/2
  }
  return 0
 }
 return {fit,at,blank,finish,columns,rules}
})()

 function analyze(c,mesh,{straighten=true,erase=true,split=true}={}){
  const input=pixels(c)
  return [0,1,2].map(side=>{
   // Don't scan two extra half pages for a single portrait.
   if(!split&&side!==2)return null
   let out=flatten(input,mesh,side,700)
   try{
    const profile={erase}
    if((straighten||erase)&&out.width<=out.height*.96&&out.width>=90&&out.height>=130){
     const measured=Paper.fit(pixels(out))
     if(measured){
      profile.paper=straighten?measured:Paper.blank(measured.gray)
      out.width=out.height=0
      out=flatten(input,mesh,side,700,profile)
      if(straighten){
       const flat=pixels(out)
       profile.paper.skew=Paper.columns(flat)
       profile.paper.slope=Paper.rules(flat)
      }
     }
    }
    return {...classify(out),...profile}
   }finally{out.width=out.height=0}
  })
 }
 function initial(image,live,angle=0,preview=false,settings={}){
  const c=sample(image,angle,1050)
  const {mesh,split,cut}=settings.single?{mesh:rectangle(),split:false,cut:.5}:settings.geometry||geometry(c,live)
  // The list and editor only need the analysis image. Keep full JPEGs compressed.
  let thumbnail='',stats
  if(preview&&(live||Math.max(image.width,image.height)>1050)){
   try{thumbnail=c.toDataURL('image/jpeg',.88)}catch{}
   if(thumbnail==='data:,')thumbnail=''
  }
  const options={split:settings.split??split,straighten:settings.straighten,erase:settings.erase}
  try{stats=analyze(c,mesh,options)}catch{
   const full=rectangle(cut)
   mesh.splice(0,3,...full)
   stats=analyze(c,mesh,options)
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
 return {initial,sample,pixels,map,rectangle,geometry,flatten,analyze,type,label,enhance,reader,classify}
})()
