// All distances are in the small, correctly oriented analysis frame.
function luminance(ctx,w,h,stand){
  const data=ctx.getImageData(0,0,w,h).data
  const gray=new Uint8Array(w*h)
  // Only the tiny outline preview needs colour. Light wooden desks
  // often have the same brightness as shaded paper.
  if(stand)gray.chroma=new Int16Array(w*h)
  for(let i=0;i<gray.length;i++){
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2]
    gray[i]=(r+2*g+b)>>2
    if(stand)gray.chroma[i]=r-b
    // A blue plastic rest can be nearly as bright as paper. Only use its
    // colour at the lower boundary, never for the saved image or text.
    if(stand && i>=w*h*.65 && b>r+17 && b>g+11)stand[i]=1
  }
  return gray
}

function median(values){
  return values.sort((a,b)=>a-b)[values.length>>1]
}

// Score both a dark trough and a persistent light/dark transition.
// A lit gutter can be brighter than one of its pages.
function findFold(gray,w,h){
  if(w<48||h<48)return null
  const reach=Math.min(h*.26,w*.145)
  const side=Math.max(5,Math.round(w*.038))
  const near=Math.max(2,Math.round(w*.012))
  let best=null,score=0
  for(const slope of [0,-.03,.03,-.06,.06]){
    for(let x=Math.round(w*.38);x<=w*.62;x++){
      let trough=0,rise=0,fall=0,deep=0,up=0,down=0
      for(let i=-12;i<=12;i++){
        const dy=reach*i/12
        const p=Math.round(h/2+dy)*w+Math.round(x+dy*slope)
        const a=(gray[p-side]+gray[p-side-1]+gray[p-side+1])/3
        const b=(gray[p+side]+gray[p+side-1]+gray[p+side+1])/3
        const dip=Math.min(a,b)-gray[p]
        const step=gray[p+near]-gray[p-near]
        if(dip>10){deep++;trough+=Math.min(65,dip)}
        if(step>16 && b-a>25){up++;rise+=Math.min(54,step)}
        if(step< -16 && a-b>25){down++;fall+=Math.min(54,-step)}
      }
      const strength=Math.max(deep>=17?trough:0,up>=18?rise:0,down>=18?fall:0)
      const rank=strength*(1-Math.abs(x/w-.5)*2-Math.abs(slope))
      if(rank>score){
        score=rank
        // On a sloping transition, place the seam towards its lit lip.
        const offset=strength===trough?0:Math.round(near*.65)*Math.sign(rise-fall)
        best={x:x+offset,slope}
      }
    }
  }
  return best
}

// Return the position of the first sustained transition from the table to paper.
function paperEdge(gray,origin,stride,pad,limit){
  let base=0
  for(let i=0;i<pad;i++)base+=gray[origin+i*stride]/pad
  for(let i=pad;i<limit;i++){
    const j=origin+i*stride
    const paper=(gray[j]+gray[j+stride]+gray[j+stride*2])/3
    if(paper>100 && paper>base+20 && paper>gray[j-2*stride]+14 && gray[j]>base+12)return i
  }
  return null
}

// A hand can hide part of a side. Use the most consistent edge across rows
// above and below the hand instead of relying on the middle of the picture.
function sideEdge(gray,w,h,fold,right){
  const candidates=[]
  const span=Math.min(h*.32,w*.17)
  const dir=right?-1:1
  const pad=Math.max(3,Math.ceil(.02*w))
  for(let i=-16;i<=16;i++){
    const y=Math.round(h/2+span*i/16)
    const origin=y*w+(right?w-1:0)
    const max=Math.round((right?w-fold:fold)-w*.195)
    const edge=paperEdge(gray,origin,dir,pad,max)
    if(edge!==null)candidates.push(right?w-1-edge:edge)
  }
  let group=[]
  for(const x of candidates){
    const nearby=candidates.filter(other=>Math.abs(x-other)<w*.035)
    if(nearby.length>group.length)group=nearby
  }
  return group.length>=12?median(group):null
}

// Each half must have an identifiable background strip above AND below it.
// Do not reuse an old boundary or infer a missing edge from the opposite page.
function horizontalEdge(gray,w,h,outer,fold,bottom,stand){
  const pad=Math.max(4,Math.ceil(h*.03))
  const depths=[]
  const stride=bottom?-w:w
  for(let i=0;i<17;i++){
    const x=Math.round(outer+(fold-outer)*(.075+.052*i))
    const origin=(bottom?h-1:0)*w+x
    const d=paperEdge(gray,origin,stride,pad,h*.43)
    // Never accept an edge touching the outside of the image. Inspect the
    // margin between the detected boundary and the sensor border as well.
    if(d===null)return null
    const inside=(gray[origin+(d+1)*stride]+gray[origin+(d+2)*stride])/2
    if(gray[origin]+12>=inside)return null
    depths.push(d)
  }
  const first=median(depths.slice(0,4)),last=median(depths.slice(-4))
  if(Math.abs(last-first)>h*.13)return null
  let clips=0
  for(let i=0;i<depths.length;i++){
    const expected=first+(last-first)*i/16
    const delta=depths[i]-expected
    if(Math.abs(delta)<=h*.065)continue
    // Narrow retaining tabs intrude INTO the bottom margin. Never excuse
    // a missing edge or a boundary closer to the screen than expected.
    if(!bottom||!stand||delta<0||delta>h*.16||i<2||i>14||++clips>3)return null
    const x=Math.round(outer+(fold-outer)*(.075+.052*i))
    const y=h-1-Math.round(expected+2)
    if(!stand[y*w+x]&&!stand[y*w+x-1]&&!stand[y*w+x+1])return null
    depths[i]=Math.round(expected)
  }
  return depths
}

// At the same page height a spread occupies less of a 16:9 sensor
// than of a 4:3 sensor. Keep a floor for the number of usable pixels.
function minimumSpreadWidth(w,h){
  return Math.max(w*.41,Math.min(w*.48,h*.70))
}

function inspectDarkDesk(gray,w,h,stand){
  const spine=findFold(gray,w,h)
  if(!spine)return {hint:'折り目を中央の点線に合わせます'}
  const fold=spine.x
  const l=sideEdge(gray,w,h,fold,false),r=sideEdge(gray,w,h,fold,true)
  if(l===null||r===null||r-l<minimumSpreadWidth(w,h)||Math.abs((l+r)/2-fold)>(r-l)*.105)
    return {spine,hint:'本の左右に余白を入れてください'}
  const edges=[]
  for(const bottom of [false,true]){
    let boundary=gray
    if(bottom&&stand){
      boundary=gray.slice()
      for(let i=Math.floor(w*h*.65);i<gray.length;i++)if(stand[i])boundary[i]=0
    }
    const left=horizontalEdge(boundary,w,h,l,fold,bottom,stand)
    const right=horizontalEdge(boundary,w,h,r,fold,bottom,stand)
    const hint=bottom?'本の下端と台が見えるまで離してください':'本の上端と台が見えるまで離してください'
    if(!left||!right)return {spine,hint,missing:bottom?'bottom':'top'}
    // Check the two outer corners and the gap between scan lines, too.
    const edgeY=bottom?h-1:0
    const gap=Math.max(3,Math.floor(h*.025))
    let run=0
    for(let x=l+1;x<r;x++){
      const y=bottom?edgeY-gap:gap
      if(boundary[edgeY*w+x]>135 || boundary[y*w+x]>135)run++
      else run=0
      if(run>=3)return {spine,hint,missing:bottom?'bottom':'top'}
    }
    const depths=left.concat(right)
    if(Math.max(...depths)-Math.min(...depths)>h*.16)return {spine,hint:'カメラを本と平行にしてください'}
    edges.push(Math.min(...depths))
  }
  const t=edges[0],b=h-1-edges[1]
  const aspect=(r-l)/(b-t)
  if(aspect<1.01||aspect>2.3||b-t<h*.22)return {spine,hint:'見開き全体を映してください'}
  const box={l,r,t,b,fold,slope:spine.slope,centered:Math.abs(fold-w/2)<=w*.05}
  return {spine,box,hint:'折り目を中央の点線に合わせます'}
}

// On a bright or patterned table the first pixel of a ray is a poor
// estimate of the background. Compare the two sides of a local edge.
// Require a continuous strip of paper beyond the edge, not a line of type.
function localEdge(g,p,d){
  const a=(g[p-d]+g[p-2*d]+g[p-3*d])/3
  const b=(g[p+d]+g[p+2*d]+g[p+3*d])/3
  if(b<103)return 0
  const step=g[p+d]-g[p-d]
  if(Math.abs(a-b)<6||Math.min(a,b)>215&&Math.abs(a-b)<24||step*(b-a)<=0||Math.abs(step)<5){
    const c=g.chroma
    if(!c||Math.abs(c[p+d])>38)return 0
    const shift=c[p-d]-c[p+d]
    if(Math.abs(shift)<7||shift*(c[p-2*d]-c[p+2*d])<40)return 0
    return Math.abs(shift)
  }
  if(Math.abs(g[p+4*d]-b)>36||Math.abs(g[p+2*d]-b)>25||
    Math.abs(g[p-2*d]-g[p-3*d])>27)return 0
  return Math.min(130,Math.abs(a-b))+.35*Math.abs(step)
}

// Fit a line through independent observations. Each scan line votes
// once. A thumb, clip or desk object cannot move the whole boundary.
function fitEdge(points,tolerance,span){
  let best=0,hits
  for(let i=0;i<points.length;i+=2){
    const a=points[i]
    for(let j=i+1;j<points.length;j+=2){
      const b=points[j]
      if(b.u-a.u<span*.35)continue
      const m=(b.v-a.v)/(b.u-a.u)
      if(Math.abs(m)>.4)continue
      const c=a.v-m*a.u
      const group=points.filter(p=>Math.abs(p.v-m*p.u-c)<=tolerance)
      if(group.length>best){best=group.length;hits=group}
    }
  }
  if(!hits)return null
  const slopes=[]
  for(const a of hits)for(const b of hits)if(b.u-a.u>span*.27)slopes.push((b.v-a.v)/(b.u-a.u))
  const m=median(slopes),c=median(hits.map(p=>p.v-m*p.u))
  return {hits,m,c}
}
function outerSide(g,w,h,right,corners=false){
  const points=[],dir=right?-1:1
  const span=corners?h*.76:Math.min(h*.56,w*.37)
  const limit=w*.54-minimumSpreadWidth(w,h)/2
  for(let i=-16;i<=16;i++){
    if(corners&&!i)continue
    const u=Math.round(corners?Math.sign(i)*h*(.22+.01*Math.abs(i)):span*i/32)
    const origin=(Math.floor(h/2)+u)*w+(right?w-1:0)
    let best=0,at
    for(let x=Math.max(4,Math.round(.018*w));x<limit&&(!at||x<=at+2);x++){
      const p=origin+x*dir
      const score=localEdge(g,p,dir)
      // A continuous stripe reaching both ends of the frame belongs
      // to the desk. Keep looking for the book behind it.
      if(score){
        const top=p%w,bottom=top+(h-1)*w
        if([top,bottom].every(j=>Math.abs(g[j-2*dir]-g[p-2*dir])<10&&
           Math.abs(g[j+2*dir]-g[p+2*dir])<10))continue
      }
      if(score>best){best=score;at=x}
    }
    if(best)points.push({u,v:right?w-1-at:at})
  }
  const fit=fitEdge(points,Math.max(2,w*.012),span)
  if(corners&&fit&&[1,-1].some(dir=>fit.hits.filter(p=>p.u*dir>0).length<5))return null
  return fit?.hits.length>=12&&Math.abs(fit.m)<.26?fit:null
}
function pageEnd(g,w,h,side,spine,bottom,stand){
  const stride=bottom?-w:w
  const pad=Math.max(4,Math.ceil(h*.025)),end=bottom?h-1:0
  const length=Math.abs(side.c-spine.x),points=[]
  const outer=side.c+(end-h/2)*side.m
  const inner=spine.x+(end-h/2)*spine.slope
  if(outer<2||outer>w-3)return null
  const origin=f=>end*w+Math.round(outer+(inner-outer)*f)
  for(let i=1;i<=36;i++){
    const f=i/39,start=origin(f)
    let best=0,at
    for(let j=pad;j<h*.37&&(!at||j<=at+2);j++){
      const score=localEdge(g,start+j*stride,stride)
      if(score>best){best=score;at=j}
    }
    if(best)points.push({u:f*length,v:at})
  }
  const fit=fitEdge(points,Math.max(3,.04*h),length)
  if(!fit||fit.hits.length<24||Math.abs(fit.m)>.36)return null
  // Both corners and the middle of *each* leaf need a visible edge.
  // In particular, never fill in a clipped corner from the other leaf.
  for(const a of [0,.28,.56,.78]){
    if(fit.hits.filter(p=>p.u>=length*a&&p.u<length*(a+.22)).length<3)return null
  }
  // A fitted line touching the first search row is ambiguous: the
  // actual corner may have left the frame, leaving only print behind.
  if(Math.min(fit.c,fit.c+fit.m*length)<pad+1||fit.hits.some(p=>p.v<=pad+1))return null
  const range=Math.ceil(h*.045)
  let lost=0
  for(let i=1;i<length*.93;i++){
    // Intersect the sloping side with the measured paper edge. Using
    // its position at the sensor border can miss a tilted corner.
    const f=i/length,predicted=Math.round(fit.c+fit.m*i)
    const dx=(side.m+(spine.slope-side.m)*f)*predicted*(bottom?-1:1)
    const start=origin(f)+Math.round(dx)
    let visible=false
    for(let j=Math.max(3,predicted-range);j<=predicted+range;j++){
      const at=start+j*stride
      if(localEdge(g,at,stride)){visible=true;break}
      // A lightly shaded page on a patterned desk can differ in hue
      // alone. Only corroborate an already fitted edge when the outer
      // colour continues all the way to the sensor boundary.
      const c=g.chroma
      if(c&&Math.abs(j-predicted)<=3&&g[at+stride]>103&&
         Math.abs(g[start]-g[at-2*stride])<5&&Math.abs(c[start]-c[at-2*stride])<3){
        const shift=c[start]-c[at+2*stride]
        if(Math.abs(shift)>=4&&shift*(c[at-stride]-c[at+stride])>=12){
          visible=true;break
        }
      }
    }
    // A page-holder can cover a narrow part of the lower edge. Never
    // grant this exception to a light strip running off the sensor.
    const p=start+stride*(predicted+2)
    // The background immediately behind the edge may be a thin,
    // uneven cover. Require a transition across the measured line.
    if(!visible&&bottom&&i>length*.07){
      const outside=g[start+stride*(predicted-4)],inside=g[start+stride*(predicted+5)]
      visible=!!stand?.[p]||inside>106&&Math.abs(inside-outside)>22&&Math.abs(inside-g[start])>22
    }
    if(visible)lost=0
    else if(++lost>=(i<length*.14?3:Math.ceil(length*.095)))return null
  }
  return fit.hits.map(p=>p.v)
}

// A faint fold can lose to a high-contrast column of print. Search near
// the measured midpoint for a continuous crease or change of illumination.
function centralFold(g,w,h,center){
  let best=0,fold
  const reach=Math.min(w*.14,h*.235)
  for(const slope of [0,-.04,.04,-.08,.08,-.12,.12]){
    for(let x=Math.round(center-.05*w);x<=center+.05*w;x++){
      let trough=0,rising=0,falling=0
      for(let i=-12;i<=12;i++){
        const y=Math.round(i*reach/12)
        const p=(Math.floor(h/2)+y)*w+Math.round(x+y*slope)
        const a=(g[p-4]+g[p-5])/2,b=(g[p+4]+g[p+5])/2
        if(Math.min(a,b)-g[p]>7)trough++
        if(g[p+2]-g[p-2]>11&&b-a>13)rising++
        if(g[p-2]-g[p+2]>11&&a-b>13)falling++
      }
      const support=Math.max(trough,rising,falling)
      const score=support-40*Math.abs(x-center)/w-3*Math.abs(slope)
      if(support>=18&&score>best){best=score;fold={x,slope}}
    }
  }
  return fold
}
function inspectSpread(gray,w,h,stand){
  const direct=inspectDarkDesk(gray,w,h,stand)
  if(direct.box||w<96||h<72||w<h)return direct
  const left=outerSide(gray,w,h,false),right=outerSide(gray,w,h,true)
  const result=inspectOutline(gray,w,h,stand,direct,left,right)
  if(result.box||!direct.spine)return result
  // A hand can cover the entire middle of a short side. Try the
  // exposed corners, but still require all four top/bottom borders.
  const a=result.blocked?.[0]===false?left:outerSide(gray,w,h,false,true)||left
  const b=result.blocked?.[1]===false?right:outerSide(gray,w,h,true,true)||right
  if(!a||!b||left&&right&&Math.abs(a.c-left.c)+Math.abs(b.c-right.c)+
     (Math.abs(a.m-left.m)+Math.abs(b.m-right.m))*h/2<2)return result
  const retry=inspectOutline(gray,w,h,stand,direct,a,b)
  return retry.box?retry:result
}
function inspectOutline(gray,w,h,stand,direct,left,right){
  if(!left||!right)return direct
  const l=Math.round(left.c),r=Math.round(right.c),center=(l+r)/2
  if(r-l<minimumSpreadWidth(w,h)||Math.abs(center-w/2)>w*.11)return direct
  let spine=direct.spine
  if(!spine||Math.abs(spine.x-center)>(r-l)*.08)spine=centralFold(gray,w,h,center)
  if(!spine||Math.abs(spine.x-center)>(r-l)*.105)return direct
  const edges=[]
  for(const bottom of [false,true]){
    const a=pageEnd(gray,w,h,left,spine,bottom,stand)
    const b=pageEnd(gray,w,h,right,spine,bottom,stand)
    if(!a||!b)return {spine,blocked:[!a,!b],missing:bottom?'bottom':'top',hint:bottom?'本の下に余白を入れてください':'本の上に余白を入れてください'}
    const low=Math.min(...a,...b)
    if(Math.max(...a,...b)-low>h*.16)return {spine,hint:'カメラを本と平行にしてください'}
    edges.push(low)
  }
  const t=edges[0],b=h-1-edges[1],aspect=(r-l)/(b-t)
  if(aspect<1.01||aspect>2.3||b-t<h*.22)return direct
  const fold=spine.x,centered=Math.abs(fold-w/2)<=w*.05
  return {spine,box:{l,r,t,b,fold,slope:spine.slope,centered,slopes:[left.m,right.m]},hint:'折り目を中央の点線に合わせます'}
}

function difference(a,b){
  if(!a||!b||a.length!==b.length)return Infinity
  let sum=0
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i])
  return sum/a.length
}

// Look for a page crossing the reading area. A slow turn can have little
// frame-to-frame motion, so also compare with the frame at capture time.
function readingArea(gray,w,h,box){
  const {l,r,t,b,fold}=box
  const cells=[]
  for(let row=0;row<32;row++){
    const y=Math.round(t+(b-t)*(.13+.74*row/31))
    for(const outer of [l,r]){
      for(let col=0;col<24;col++){
        const x=Math.round(fold+(outer-fold)*(.09+.70*col/23))
        const p=y*w+x
        cells.push((2*gray[p]+gray[p-w]+gray[p+w]+gray[p-1]+gray[p+1])/6)
      }
    }
  }
  const mean=cells.reduce((a,b)=>a+b,0)/cells.length
  return cells.map(c=>c-mean)
}

function updateTurn(s,frame,current){
  if(!s.lastBox||s.moved)return
  // A rotation can change the dimensions while the camera stays open.
  // Never apply stale pixel coordinates to a new frame size.
  const sameSize=frame.w===s.lastFrame.w&&frame.h===s.lastFrame.h
  const sample=sameSize?readingArea(frame.gray,frame.w,frame.h,s.lastBox):current
  if(!sample)return
  const delta=difference(s.print,sample)
  if(delta>13 || (delta>6 && s.lastDelta>6))s.moved=true
  s.lastDelta=delta
}

// After a small nudge the same lines can move between sample points.
// Match local contrasts on each leaf, allowing for translation and
// rounding of the detected edges. A change on either side is enough.
function sameSpread(a,b){
  if(!a?.box||!b.box||a.w!==b.w||a.h!==b.h)return false
  const {l,r,t,b:bottom,fold}=a.box,w=a.w
  const dx=Math.round((b.box.l+b.box.r-l-r)/2)
  const dy=Math.round((b.box.t+b.box.b-t-bottom)/2)
  if(Math.abs(dx)>.06*w||Math.abs(dy)>.06*a.h)return false
  const smooth=(d,p)=>2*d[p]+d[p-1]+d[p+1]+d[p-w]+d[p+w]
  const local=(d,p)=>smooth(d,p)-smooth(d,p+4*w+3)
  function matches(start,end){
    for(let j=dy-1;j<=dy+1;j++)for(let i=dx-1;i<=dx+1;i++){
      const offset=j*w+i
      let ab=0,aa=0,bb=0
      for(let y=Math.round(t+.13*(bottom-t));y<bottom-.13*(bottom-t);y+=3){
        for(let x=Math.round(start);x<end;x+=3){
          const p=y*w+x,q=p+offset
          if(q<w||q+5*w+3>=b.gray.length)continue
          const u=local(a.gray,p),v=local(b.gray,q)
          ab+=u*v;aa+=u*u;bb+=v*v
        }
      }
      if(ab>.54*Math.sqrt(aa*bb)&&aa>bb*.5&&bb>aa*.5)return true
    }
    return false
  }
  return matches(l+.10*(r-l),fold-w*.045)&&matches(fold+w*.045,r-.10*(r-l))
}

// Test the concentration of contrast across 4 px in a larger preview.
// One abrupt step gives 1, a smooth ramp about .25. Use both axes so
// horizontal and vertical type, or a diagram, can provide the edges.
function measureDetail(gray,w,h,box,scale,right){
  const {l,r,t,b,fold}=box
  const x0=Math.round(((right?fold:l)+3)*scale)
  const x1=Math.round(((right?r:fold)-3)*scale)-4
  const y0=Math.round((t+4)*scale),y1=Math.min(h-4,Math.round((b-4)*scale)-4)
  let detail=0,weight=0,brightness=0,count=0
  function edge(p,d){
    const range=Math.abs(gray[p]-gray[p+4*d])
    if(range<36)return
    let peak=0
    for(let k=0;k<4;k++,p+=d)peak=Math.max(peak,Math.abs(gray[p]-gray[p+d]))
    detail+=Math.min(peak,range)
    weight+=range
  }
  for(let y=y0;y<y1;y+=3){
    for(let x=x0;x<x1;x+=3){
      const p=y*w+x
      brightness+=gray[p]
      count++
      edge(p,1);edge(p,w)
    }
  }
  // For a mostly blank leaf use its outside edge, not the gutter shadow.
  if(weight<10000){
    const x=Math.round((right?r:l)*scale)
    for(let y=y0;y<y1;y+=2){
      for(let j=Math.max(0,x-12);j<Math.min(w-4,x+12);j++)edge(y*w+j,1)
    }
  }
  return {sharpness:weight>=8000?detail/weight:null,light:brightness/count}
}

// One local PCM recording for both the media element and the Web Audio fallback.
// A short silent lead-in lets the camera-opening tap prime playback quietly.
function makeChime(){
  const rate=22050
  const samples=new Float32Array(Math.round(rate*.54))
  for(const [start,length,hz] of [[.065,.18,784],[.266,.26,1046.5]]){
    for(let i=0;i<length*rate;i++){
      const t=i/rate,phase=2*Math.PI*hz*t
      const envelope=Math.min(1,t/.008,(length-t)/.065)*Math.exp(-3*t)
      samples[Math.round(start*rate)+i]=envelope*(.56*Math.sin(phase)+.09*Math.sin(2*phase))
    }
  }
  const bytes=new ArrayBuffer(44+samples.length*2)
  const view=new DataView(bytes)
  function tag(i,text){for(const c of text)view.setUint8(i++,c.charCodeAt(0))}
  tag(0,'RIFF')
  view.setUint32(4,bytes.byteLength-8,true)
  tag(8,'WAVEfmt ')
  view.setUint32(16,16,true)
  view.setUint16(20,1,true)
  view.setUint16(22,1,true)
  view.setUint32(24,rate,true)
  view.setUint32(28,rate*2,true)
  view.setUint16(32,2,true)
  view.setUint16(34,16,true)
  tag(36,'data')
  view.setUint32(40,bytes.byteLength-44,true)
  samples.forEach((v,i)=>view.setInt16(44+i*2,Math.round(32767*v),true))
  return {rate,samples,wav:new Blob([bytes],{type:'audio/wav'})}
}

function createFeedbackSound(){
  const {rate,samples,wav}=makeChime()
  let player,url,context,buffer,source,attempt=0
  try{
    player=new Audio()
    player.preload='auto'
    url=URL.createObjectURL(wav)
    player.src=url
  }catch{player=null}
  function prepare(){
    // Called synchronously within a user gesture, before camera permission.
    try{
      if(!context||context.state==='closed'){
        const AudioEngine=window.AudioContext||window.webkitAudioContext
        context=new AudioEngine()
        buffer=context.createBuffer(1,samples.length,rate)
        buffer.getChannelData(0).set(samples)
      }
      if(context.state!=='running')context.resume().catch(()=>{})
    }catch{context=null}
  }
  function stop(){
    attempt++
    player?.pause()
    if(source){source.stop();source=null}
  }
  async function play(prime=false){
    const id=++attempt
    let timer
    try{
      if(!player)throw new Error('No media playback')
      player.currentTime=0
      await Promise.race([player.play(),new Promise((_,reject)=>{timer=setTimeout(reject,800)})])
      if(prime&&attempt===id)player.pause()
    }catch{
      if(attempt!==id)return
      player?.pause()
      if(prime)return
      if(!context)throw new Error('No audio output')
      clearTimeout(timer)
      if(context.state!=='running'){
        await Promise.race([context.resume(),new Promise((_,reject)=>{timer=setTimeout(reject,700)})])
      }
      if(attempt!==id)return
      if(context.state!=='running')throw new Error('Audio suspended')
      source=context.createBufferSource()
      source.buffer=buffer
      source.connect(context.destination)
      source.start()
    }finally{clearTimeout(timer)}
  }
  function close(){
    stop()
    if(url)URL.revokeObjectURL(url)
    context?.close().catch(()=>{})
  }
  return {prepare,play,stop,close}
}

;(()=>{
  const el=id=>document.getElementById(id)
  const camera=el('camera'),video=camera.querySelector('video')
  const finder=el('viewfinder'),viewport=el('preview')
  const landscape=el('landscape'),flip=el('flip')
  const overlay=camera.querySelector('canvas'),pen=overlay.getContext('2d')
  const preview=document.createElement('canvas')
  const ctx=preview.getContext('2d',{willReadFrequently:true})
  const start=el('auto'),snap=el('snap'),pause=el('pause'),done=el('done')
  const state=el('state'),bar=el('progress').firstElementChild,sound=el('sound')
  const testSound=el('testSound'),feedback=el('feedback')
  let session=null
  // Count distinct frames as well as elapsed time. Sample focus during
  // this window, so sharpness checks don't add a second waiting period.
  const hold=260,minSamples=4
  const probe=document.createElement('canvas')
  const detail=probe.getContext('2d',{willReadFrequently:true})
  function message(text,fraction=0){
    if(state.textContent!==text)state.textContent=text
    bar.style.width=Math.min(100,100*fraction)+'%'
  }
  function reset(s){
    s.anchor=null
    s.reference=null
    s.since=0
    s.samples=0
    s.sharp=0
    s.focus=null
    s.focusAt=-Infinity
  }
  // The display can rotate before the video track, or stay locked in portrait.
  // In locked mode rotate the entire UI and counter-rotate the incoming pixels.
  function layout(){
    const s=session
    if(!s||!camera.open)return
    const width=camera.clientWidth,height=camera.clientHeight
    const nativeWide=width>height
    const turn=!nativeWide&&s.forced?(s.reverse?-90:90):0
    const wide=nativeWide||s.forced
    const angle=Number(window.orientation ?? screen.orientation?.angle ?? 90)
    const direction=turn||(angle===-90||angle===270?-90:90)
    const sideways=wide && video.videoHeight>video.videoWidth
    const rotation=(sideways?-direction:0)+(s.inverted?180:0)
    const key=[width,height,video.videoWidth,video.videoHeight,turn,rotation].join('/')
    if(key!==s.geometry){
      s.geometry=key
      s.rotation=rotation
      reset(s)
      s.greenAt=0
      finder.style.width=(turn?height:width)+'px'
      finder.style.height=(turn?width:height)+'px'
      finder.style.left=finder.style.top=turn?'50%':'0'
      finder.style.transform=turn?'translate(-50%,-50%) rotate('+turn+'deg)':'none'
      finder.classList.toggle('wide',wide)
      finder.classList.toggle('compact',wide&&Math.min(width,height)<310)
      landscape.hidden=nativeWide
      landscape.textContent=turn?'縦向き':'横向き'
      flip.hidden=!wide
      flip.textContent=turn?'左右切替':'上下反転'
      video.style.setProperty('--rotation',rotation+'deg')
      pen.clearRect(0,0,overlay.width,overlay.height)
    }
    const vw=sideways?viewport.clientHeight+'px':'100%'
    const vh=sideways?viewport.clientWidth+'px':'100%'
    if(video.style.width!==vw)video.style.width=vw
    if(video.style.height!==vh)video.style.height=vh
  }
  landscape.onclick=()=>{
    session.forced=!session.forced
    session.reverse=session.inverted=false
    layout()
  }
  flip.onclick=()=>{
    if(session.forced&&camera.clientWidth<=camera.clientHeight)session.reverse=!session.reverse
    else session.inverted=!session.inverted
    layout()
  }
  window.addEventListener('resize',layout)
  window.addEventListener('orientationchange',layout)
  video.addEventListener('resize',layout)
  // Use the same transform for detection and high-resolution JPEG output.
  function project(target,rotation){
    const {width,height}=target.canvas
    const swap=rotation%180!==0
    target.save()
    target.translate(width/2,height/2)
    target.rotate(rotation*Math.PI/180)
    const w=swap?height:width,h=swap?width:height
    target.drawImage(video,-w/2,-h/2,w,h)
    target.restore()
  }
  function draw(w,h,box,spine,ready,missing){
    const scale=4
    if(overlay.width!==w*scale||overlay.height!==h*scale){
      overlay.width=w*scale
      overlay.height=h*scale
    }
    pen.setTransform(scale,0,0,scale,0,0)
    pen.clearRect(0,0,w,h)
    pen.strokeStyle=ready?'#61ffbd':'#ffca71'
    pen.lineWidth=1.4
    pen.shadowColor='#091c18'
    pen.shadowBlur=4
    pen.setLineDash([])
    if(box)pen.strokeRect(box.l,box.t,box.r-box.l,box.b-box.t)
    pen.beginPath()
    pen.setLineDash([4,2])
    pen.moveTo(w/2,0)
    pen.lineTo(w/2,h)
    pen.stroke()
    for(const edge of ['top','bottom']){
      const y=h*(edge==='top' ? .07 : .93)
      pen.save()
      pen.strokeStyle=edge===missing?'#ff644d':'#ffffffc9'
      pen.lineWidth=edge===missing ? 1.7 : .65
      pen.setLineDash([5,3])
      pen.beginPath()
      pen.moveTo(0,y)
      pen.lineTo(w,y)
      pen.stroke()
      pen.restore()
    }
    if(spine){
      pen.setLineDash([])
      pen.fillStyle=pen.strokeStyle
      const top=box?.t??h*.16,bottom=box?.b??h*.84
      const xAt=y=>spine.x+(y-h/2)*spine.slope
      pen.lineWidth=.75
      pen.beginPath()
      pen.moveTo(xAt(top),top)
      pen.lineTo(xAt(bottom),bottom)
      pen.stroke()
      for(const y of [top,bottom]){
        pen.beginPath()
        pen.arc(xAt(y),y,2.6,0,2*Math.PI)
        pen.fill()
      }
    }
  }
  function analyze(s){
    layout()
    if(!video.videoWidth||!video.videoHeight||video.readyState<2)return null
    const swap=s.rotation%180!==0
    const width=swap?video.videoHeight:video.videoWidth
    const height=swap?video.videoWidth:video.videoHeight
    const factor=256/Math.max(width,height)
    const w=Math.round(width*factor),h=Math.round(height*factor)
    if(w!==preview.width||h!==preview.height){
      preview.width=w
      preview.height=h
      reset(s)
      s.greenAt=0
    }
    project(ctx,s.rotation)
    const stand=new Uint8Array(w*h)
    const gray=luminance(ctx,w,h,stand)
    return {gray,w,h,width,height,rotation:s.rotation,...inspectSpread(gray,w,h,stand)}
  }
  function focusReady(s,frame,now){
    const {width,height,w,box,rotation}=frame
    const k=Math.min(1,1024/Math.max(width,height))
    const W=Math.round(width*k),H=Math.round(height*k)
    if(probe.width!==W||probe.height!==H){probe.width=W;probe.height=H}
    project(detail,rotation)
    const gray=luminance(detail,W,H)
    const scores=[false,true].map(right=>measureDetail(gray,W,H,box,W/w,right))
    // An unprinted or very low-contrast area cannot give a reliable score.
    // Accept it if stable rather than requiring letters on both pages.
    const soft=scores.some(({sharpness:x})=>x!==null&&x<.40)
    // The motion signature removes mean brightness. Also wait for the
    // camera's exposure to settle when it first sees white paper.
    const changing=s.focus&&scores.some(({sharpness:x,light},i)=>{
      const prev=s.focus[i]
      return Math.abs(light-prev.light)>9||
        (x!==null&&prev.sharpness!==null&&Math.abs(x-prev.sharpness)>.07)
    })
    s.focus=scores
    s.focusAt=now
    s.sharp=soft?0:changing?1:s.sharp+1
    return s.sharp>=2
  }
  function stable(s,frame,sample,now){
    if(now-s.checked>240||['l','r','t','b','fold'].some(k=>Math.abs(frame.box[k]-s.reference.box[k])>2))return false
    const recent=difference(sample,s.previous),drift=difference(sample,s.anchor)
    if(recent<=6&&drift<=8)return true
    // Rounding the fold or page boundary by a single preview pixel
    // can move an entire line of type across the sample grid. Only
    // accept this if the print on BOTH leaves still matches.
    return recent<15&&drift<15&&sameSpread(s.reference,frame)
  }
  function tick(s){
    if(s!==session||s.taking)return
    const frame=analyze(s)
    if(!frame){reset(s);s.greenAt=0;return}
    const {gray,w,h,box}=frame
    const now=performance.now()
    const sample=box?readingArea(gray,w,h,box):null
    if(s.locked)updateTurn(s,frame,sample)
    const duplicate=s.locked&&(!s.moved||difference(s.print,sample)<5||sameSpread(s.lastFrame,frame))
    const ready=box?.centered&&!s.paused&&!duplicate
    draw(w,h,box,frame.spine,ready,frame.missing)
    if(!ready){
      reset(s)
      s.greenAt=0
      if(s.paused)message('自動撮影を一時停止中')
      else if(!box?.centered){
        s.searching??=now
        if(now-s.searching>2800&&frame.missing){
          const where=frame.missing==='top'?'上端':'下端'
          message(where+'を確認できません。濃い無地の台に置き、少し離してください')
        }else message(frame.hint)
      }
      else message('撮影済みです。次のページを開いてください')
      return
    }
    if(!s.greenAt){
      s.searching=null
      s.greenAt=now
      if(!feedback.classList.contains('warning'))feedback.textContent=''
    }
    // Normalising both pages to the fold can hide a slow drift of the
    // whole book. Require both the print AND the outline to hold still.
    if(s.anchor&&!stable(s,frame,sample,now))reset(s)
    if(!s.anchor){
      s.anchor=sample
      s.reference=frame
      s.since=now
    }
    s.previous=sample
    s.checked=now
    s.samples++
    const elapsed=now-s.since
    const settled=elapsed>=hold&&s.samples>=minSamples
    // Check the exact frame we save. Separate the probes enough to
    // observe autofocus and exposure changes even at a high frame rate.
    if(s.samples>=2&&(!s.focus||now-s.focusAt>=(settled?105:hold))){
      const clear=focusReady(s,frame,now)
      if(settled&&clear){capture(s,frame,true);return}
    }
    if(s.focus&&(!s.sharp||settled)){
      message(elapsed>1800?'照明とピントを確認してください':'明るさとピントを確認中です',.9)
      return
    }
    message(now-s.greenAt>1200?'本とカメラの揺れを抑えてください':'そのまま静止してください',Math.min(.9,elapsed/hold,s.samples/minSamples))
  }
  // Count distinct camera frames when available. Do not let a stalled
  // video or a delayed timer count as a whole interval of stillness.
  function watch(s){
    const run=()=>{
      if(s!==session||s.taking)return
      try{tick(s)}catch{finish('カメラの映像を読み取れませんでした。手動撮影をお試しください。')}
    }
    const presented=()=>{
      try{
        const q=video.getVideoPlaybackQuality?.()
        return q?.totalVideoFrames>0?q.totalVideoFrames-(q.droppedVideoFrames||0):null
      }catch{return null}
    }
    const callbacks=typeof video.requestVideoFrameCallback==='function'
    const next=now=>{
      if(s!==session)return
      s.callback=video.requestVideoFrameCallback(next)
      s.lastCallback=now
      s.received=true
      if(now-s.lastTick<(s.greenAt?38:64))return
      s.lastTick=now
      s.presented=presented()
      s.videoTime=video.currentTime
      run()
    }
    s.lastTick=-Infinity
    s.lastCallback=callbacks?performance.now():-Infinity
    if(callbacks)s.callback=video.requestVideoFrameCallback(next)
    // The media clock can continue to run on a frozen stream. Only
    // fall back to the clock on platforms with no usable frame signal.
    s.timer=setInterval(()=>{
      const now=performance.now()
      if(now-s.lastCallback<185)return
      const count=presented()
      if(count===null?(s.received||video.currentTime===s.videoTime):count===s.presented)return
      s.presented=count
      s.videoTime=video.currentTime
      s.lastTick=now
      run()
    },55)
  }
  function controls(disabled){
    landscape.disabled=flip.disabled=pause.disabled=snap.disabled=disabled
  }
  const enabled=()=>sound.getAttribute('aria-pressed')==='true'
  function notify(s,text,warning=false){
    clearTimeout(s.notice)
    feedback.classList.toggle('warning',warning)
    feedback.textContent=text
    s.notice=setTimeout(()=>{feedback.textContent=''},warning?4200:950)
  }
  function chime(s,preview=false){
    if(!enabled())return
    if(preview){
      s.audio.prepare()
      notify(s,'撮影音の試聴')
    }
    s.audio.play().catch(()=>{
      if(s===session&&enabled())notify(s,'音を再生できません。「試聴」で再試行してください。',true)
    })
  }
  async function capture(s,frame,auto=false){
    if(!frame||s.taking||session!==s)return
    s.taking=true
    controls(true)
    done.disabled=true
    message('撮影中…',1)
    const canvas=document.createElement('canvas')
    try{
      const scale=Math.min(1,2800/Math.max(frame.width,frame.height))
      canvas.width=Math.round(frame.width*scale)
      canvas.height=Math.round(frame.height*scale)
      project(canvas.getContext('2d'),frame.rotation)
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.94))
      if(session!==s)return
      if(!blob?.size)throw new Error('No image')
      storeCapture(blob,canvas,frame)
      el('shots').textContent=++s.count+'枚'
      s.lastBox=frame.box??{l:frame.w*.12,r:frame.w*.88,t:frame.h*.1,b:frame.h*.9,fold:frame.w*.5}
      s.lastFrame=frame
      s.locked=true
      s.moved=false
      s.lastDelta=0
      s.print=readingArea(frame.gray,frame.w,frame.h,s.lastBox)
      const duration=auto&&s.greenAt?'　'+((performance.now()-s.greenAt)/1000).toFixed(2)+'秒':''
      message('次のページを開いてください',1)
      notify(s,'✓ '+s.count+'枚目を撮影'+duration)
      chime(s)
      draw(frame.w,frame.h,frame.box,frame.spine,false,frame.missing)
    }catch{
      message('撮影できませんでした。再度お試しください')
    }finally{
      canvas.width=canvas.height=0
      if(session===s){
        reset(s)
        s.greenAt=0
        s.taking=false
        done.disabled=false
        controls(false)
        if(s.stopReason)finish(s.stopReason)
      }
    }
  }
  function finish(reason){
    const s=session
    if(!s)return
    if(s.taking){
      s.stopReason=reason||'カメラを停止しました。'
      s.stream?.getTracks().forEach(track=>track.stop())
      return
    }
    session=null
    clearInterval(s.timer)
    if(s.callback!=null)video.cancelVideoFrameCallback?.(s.callback)
    probe.width=probe.height=0
    clearTimeout(s.notice)
    feedback.textContent=''
    s.audio.close()
    s.stream?.getTracks().forEach(track=>track.stop())
    video.srcObject=null
    pen.clearRect(0,0,overlay.width,overlay.height)
    camera.close()
    if(s.count)grid=Math.floor((pages.reduce((n,p)=>n+sides(p).length,0)-1)/perGrid)
    render()
    if(reason)note.textContent=reason
    else if(s.count)note.textContent=s.count+'枚撮影しました。保存するページを選んでください。'+
      (mode.value==='original'?'補正なしで保存します。':'紙面は確認時とPDF作成時に補正します。')
  }
  start.onclick=async()=>{
    if(session||document.body.classList.contains('busy'))return
    const s=session={count:0,paused:false,taking:false,greenAt:0,forced:true,reverse:false,inverted:false}
    el('shots').textContent='0枚'
    pause.textContent='一時停止'
    done.disabled=false
    controls(true)
    message('カメラを起動中…')
    camera.showModal()
    layout()
    s.audio=createFeedbackSound()
    if(enabled()){
      s.audio.prepare()
      s.audio.play(true)
    }
    try{
      const stream=await navigator.mediaDevices.getUserMedia({
        audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920},aspectRatio:{ideal:4/3}}
      })
      if(session!==s){stream.getTracks().forEach(track=>track.stop());return}
      s.stream=stream
      stream.getVideoTracks()[0].onended=()=>{if(session===s)finish('カメラが停止しました。再度開いてください。')}
      video.srcObject=stream
      await video.play()
      if(session!==s)return
      controls(false)
      watch(s)
    }catch(e){
      if(session===s)finish(e.name==='NotAllowedError'?'カメラの使用を許可してから、もう一度お試しください。':'カメラを開けませんでした。手動撮影をお試しください。')
    }
  }
  function setSound(on){
    sound.setAttribute('aria-pressed',String(on))
    sound.textContent=on?'音あり':'消音'
    testSound.disabled=!on
    if(on)chime(session,true)
    else{
      session.audio.stop()
      notify(session,'消音にしました')
    }
  }
  sound.onclick=()=>setSound(!enabled())
  testSound.onclick=()=>chime(session,true)
  pause.onclick=()=>{
    session.paused=!session.paused
    pause.textContent=session.paused?'再開':'一時停止'
    session.greenAt=0
    reset(session)
  }
  snap.onclick=()=>capture(session,analyze(session))
  done.onclick=()=>finish()
  camera.oncancel=e=>{e.preventDefault();if(!session.taking)finish()}
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)finish('カメラを停止しました。撮影を続けるには再度開いてください。')
  })
  window.addEventListener('pagehide',()=>finish())
})()
