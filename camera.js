// Work on a small greyscale copy. The guides never touch the captured photo.
function findSpread(gray,w,h){
  const at=(x,y)=>gray[Math.round(y)*w+Math.round(x)]
  const median=a=>a.sort((a,b)=>a-b)[a.length>>1]
  // Scan in from the background. Require a sustained rise into the paper,
  // with visible background on each side, rather than just a text stroke.
  function edge(length,pixel){
    const pad=Math.max(4,Math.round(length*.025))
    let base=0
    for(let j=0;j<pad;j++)base+=pixel(j)/pad
    for(let i=pad;i<length*.41;i++){
      const paper=(pixel(i)+pixel(i+1)+pixel(i+2)+pixel(i+3))/4
      if(paper>100 && paper>base+24 && paper>pixel(i-3)+14)return i+1
    }
    return null
  }
  function bounds(length,t0,t1,sample){
    const first=[],last=[]
    for(let line=0;line<19;line++){
      const t=t0+(t1-t0)*line/18
      const a=edge(length,i=>sample(i,t))
      const b=edge(length,i=>sample(length-1-i,t))
      if(a!==null)first.push(a)
      if(b!==null)last.push(length-1-b)
    }
    function consensus(values){
      const center=median(values)
      if(values.filter(v=>Math.abs(v-center)<length*.045).length<12)return null
      return center
    }
    const lo=consensus(first),hi=consensus(last)
    if(lo===null||hi===null)return null
    return [lo,hi]
  }
  const sides=bounds(w,h*.40,h*.60,at) // sample only the central band
  if(!sides)return null
  const [l,r]=sides,bw=r-l
  if(bw<w*.55)return null
  const ends=bounds(h,l+bw*.12,r-bw*.12,(y,x)=>at(x,y))
  if(!ends)return null
  const [t,b]=ends,bh=b-t
  if(bw/bh<1.04||bw/bh>2.3||bh<h*.22)return null
  // Verify that outer corners have not left the frame, including tilted books.
  const full=bounds(w,t+bh*.08,b-bh*.08,at)
  if(!full||Math.abs(full[0]-l)+Math.abs(full[1]-r)>w*.05)return null
  for(const x of [l+bw*.09,r-bw*.09]){
    if(at(x,1)>at(x,t+bh*.05)-16||at(x,h-2)>at(x,b-bh*.05)-16)return null
  }
  // The gutter casts a vertical shadow between two lighter page interiors.
  const mid=(l+r)/2
  let best=0,fold=null
  for(let x=Math.round(mid-bw*.065);x<=mid+bw*.065;x++){
    let votes=0,score=0
    for(let i=0;i<24;i++){
      const y=t+bh*(.08+.84*i/23)
      const flank=d=>(at(x+d*bw*.04,y)+at(x+d*bw*.06,y)+at(x+d*bw*.08,y))/3
      const contrast=Math.min(flank(-1),flank(1))-at(x,y)
      if(contrast>9){votes++;score+=Math.min(contrast,60)}
    }
    if(votes>=14&&score>best){best=score;fold=x}
  }
  if(fold===null)return null
  return {l,r,t,b,fold,centered:Math.abs(fold-w/2)<=w*.05}
}

function difference(a,b){
  if(!a||!b||a.length!==b.length)return Infinity
  let sum=0
  for(let i=0;i<a.length;i++)sum+=Math.abs(a[i]-b[i])
  return sum/a.length
}

// Compare the printed areas in page-relative coordinates, excluding the rim.
function pagePrint(gray,w,box){
  const {l,r,t,b}=box
  const cells=[]
  for(let y=0;y<32;y++)for(let x=0;x<48;x++){
    let sum=0
    for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const px=Math.round(l+(r-l)*(.08+.84*(x+i/3)/48))
      const py=Math.round(t+(b-t)*(.09+.82*(y+j/3)/32))
      sum+=gray[py*w+px]
    }
    cells.push(sum/9)
  }
  const mean=cells.reduce((a,b)=>a+b,0)/cells.length
  return cells.map(c=>c-mean)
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
  let session=null,audio
  const hold=1300
  function message(text,fraction=0){
    if(state.textContent!==text)state.textContent=text
    bar.style.width=Math.min(100,100*fraction)+'%'
  }
  function reset(s){
    s.anchor=null
    s.since=0
  }
  // The display can rotate before the video track, or stay locked in portrait.
  // In locked mode rotate the entire UI and counter-rotate the incoming pixels.
  function layout(){
    const s=session
    if(!s||!camera.open)return
    const width=camera.clientWidth,height=camera.clientHeight
    const nativeWide=width>height
    if(nativeWide)s.forced=false
    const turn=s.forced?(s.reverse?-90:90):0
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
      s.previous=null
      s.until=performance.now()+300
      finder.style.width=(turn?height:width)+'px'
      finder.style.height=(turn?width:height)+'px'
      finder.style.setProperty('--turn',turn+'deg')
      finder.classList.toggle('wide',wide)
      finder.classList.toggle('compact',wide&&Math.min(width,height)<310)
      landscape.hidden=nativeWide
      landscape.textContent=turn?'縦に戻す':'横向き'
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
    if(session.forced)session.reverse=!session.reverse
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
  function draw(w,h,box,ready){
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
    if(box){
      pen.setLineDash([])
      pen.fillStyle=pen.strokeStyle
      for(const y of [box.t,box.b]){
        pen.beginPath()
        pen.arc(box.fold,y,2.6,0,2*Math.PI)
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
      s.previous=null
    }
    project(ctx,s.rotation)
    const data=ctx.getImageData(0,0,w,h).data
    const gray=new Uint8Array(w*h)
    for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])>>2
    return {gray,w,h,width,height,rotation:s.rotation,box:findSpread(gray,w,h)}
  }
  function tick(s){
    if(s!==session||s.taking)return
    const frame=analyze(s)
    if(!frame){reset(s);return}
    const {gray,w,h,box}=frame
    const now=performance.now()
    const motion=difference(gray,s.previous)
    s.previous=gray
    const ready=box?.centered&&!s.paused
    draw(w,h,box,ready)
    if(s.paused){message('自動撮影を一時停止中');return}
    if(s.locked && Number.isFinite(motion) && motion>9)s.moved=true
    if(now<s.until)return
    if(!ready||motion>5||difference(gray,s.anchor)>7)reset(s)
    if(s.locked){
      // Re-arm only after movement followed by a different, stable spread.
      if(!s.moved||!ready||motion>5||
         (s.print&&difference(s.print,pagePrint(gray,w,box))<7)){
        message('撮影済みです。次のページを開いてください')
        return
      }
    }
    if(!box){message('見開き全体を映してください');return}
    if(!box.centered){message('折り目を中央の点線に合わせます');return}
    if(motion>5){message('そのまま静止してください');return}
    if(!s.anchor){s.anchor=gray;s.since=now}
    const elapsed=now-s.since
    message('そのまま静止してください',elapsed/hold)
    if(elapsed>=hold)capture(s,frame)
  }
  function controls(disabled){
    landscape.disabled=flip.disabled=pause.disabled=snap.disabled=disabled
  }
  function chime(){
    if(!audio||sound.getAttribute('aria-pressed')!=='true')return
    const tone=audio.createOscillator(),gain=audio.createGain()
    const time=audio.currentTime
    tone.frequency.value=880
    gain.gain.setValueAtTime(.1,time)
    gain.gain.exponentialRampToValueAtTime(.001,time+.18)
    tone.connect(gain).connect(audio.destination)
    tone.start()
    tone.stop(time+.19)
  }
  async function capture(s,frame){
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
      if(!blob)throw new Error('No image')
      pages.push({blob,url:URL.createObjectURL(blob),angle:0})
      el('shots').textContent=++s.count+'枚'
      s.locked=true
      s.moved=false
      s.print=frame.box?pagePrint(frame.gray,frame.w,frame.box):null
      message(s.count+'枚目を撮影しました',1)
      try{chime()}catch{}
    }catch{
      message('撮影できませんでした。再度お試しください')
    }finally{
      canvas.width=canvas.height=0
      if(session===s){
        reset(s)
        s.until=performance.now()+1100
        s.taking=false
        done.disabled=false
        controls(false)
      }
    }
  }
  function finish(reason){
    const s=session
    if(!s)return
    session=null
    clearInterval(s.timer)
    s.stream?.getTracks().forEach(track=>track.stop())
    video.srcObject=null
    pen.clearRect(0,0,overlay.width,overlay.height)
    camera.close()
    render()
    if(reason)note.textContent=reason
    else if(s.count)note.textContent=s.count+'枚追加しました。PDFを保存してください。'
    if(audio){audio.close().catch(()=>{});audio=null}
  }
  start.onclick=async()=>{
    if(session||document.body.classList.contains('busy'))return
    const s=session={count:0,paused:false,taking:false,until:0,forced:false,reverse:false,inverted:false}
    el('shots').textContent='0枚'
    pause.textContent='一時停止'
    done.disabled=false
    controls(true)
    message('カメラを起動中…')
    camera.showModal()
    layout()
    try{
      audio=new AudioContext()
      audio.resume().catch(()=>{})
    }catch{}
    try{
      const stream=await navigator.mediaDevices.getUserMedia({
        audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2160},aspectRatio:{ideal:4/3}}
      })
      if(session!==s){stream.getTracks().forEach(track=>track.stop());return}
      s.stream=stream
      stream.getVideoTracks()[0].onended=()=>{if(session===s)finish('カメラが停止しました。再度開いてください。')}
      video.srcObject=stream
      await video.play()
      if(session!==s)return
      controls(false)
      s.timer=setInterval(()=>{
        try{tick(s)}catch{finish('カメラの映像を読み取れませんでした。手動撮影をお試しください。')}
      },125)
    }catch(e){
      if(session===s)finish(e.name==='NotAllowedError'?'カメラの使用を許可してから、もう一度お試しください。':'カメラを開けませんでした。手動撮影をお試しください。')
    }
  }
  sound.onclick=()=>{
    const on=sound.getAttribute('aria-pressed')!=='true'
    sound.setAttribute('aria-pressed',String(on))
    sound.textContent=on?'音あり':'消音'
    if(on)audio?.resume().catch(()=>{})
  }
  pause.onclick=()=>{
    session.paused=!session.paused
    pause.textContent=session.paused?'再開':'一時停止'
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
