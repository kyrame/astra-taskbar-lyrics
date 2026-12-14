'use strict'
const body=document.body,cover=document.querySelector('#cover'),img=document.querySelector('img')
const lyrics=document.querySelector('#lyrics'),clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
let cfg,packet,row,art='',tint,raf=0,last=0,volumeTimer,hidden=true
const volume=document.querySelector('#volume')
const albumPage=location.search==='?album=1'
img.draggable=false
const variable=(name,value)=>body.style.setProperty('--'+name,value)
function palette(){
  if(!cfg)return
  const dark=!(cfg.light??!matchMedia('(prefers-color-scheme: dark)').matches)
  const color=(s,f)=>/^#[\da-f]{6}$/i.test(s)?s:f
  const ink=cfg.theme==='custom'?color(cfg.ink,'#ffffff'):
    (cfg.theme==='light'||(cfg.theme==='auto'&&dark))?'#ffffff':'#14171c'
  variable('ink',ink)
  const [r,g,b]=[1,3,5].map(i=>parseInt(ink.slice(i,i+2),16))
  const bright=(r*3+g*6+b)>1280
  let accent=ink
  if(cfg.accentMode==='custom')accent=color(cfg.accent,ink)
  else if(cfg.accentMode==='album'){
    const base=tint||[47,142,209],hi=Math.max(...base),lo=Math.min(...base)
    if(hi-lo>12){
      const rgb=base.map(v=>Math.round((bright?126:8)+(v-lo)/(hi-lo)*(bright?129:139)))
      accent='rgb('+rgb.join(',')+')'
    }
  }
  variable('accent',accent)
}
img.onload=()=>{
  if(!art)return
  img.hidden=false
  const c=document.createElement('canvas')
  c.width=c.height=16
  const ctx=c.getContext('2d')
  ctx.drawImage(img,0,0,16,16)
  const pixels=ctx.getImageData(0,0,16,16).data,sum=[0,0,0]
  let total=0
  for(let i=0;i<pixels.length;i+=4){
    const rgb=pixels.subarray(i,i+3)
    const weight=(1+Math.max(...rgb)-Math.min(...rgb))**2*pixels[i+3]
    total+=weight
    for(let j=0;j<3;j++)sum[j]+=weight*rgb[j]
  }
  tint=total?sum.map(v=>v/total):null
  palette()
}
function make(parent,cls,text){
  const el=document.createElement('div')
  el.className=cls
  if(text)el.textContent=text
  parent.append(el)
  return el
}
function draw(transition=false){
  if(hidden||!cfg||!packet)return
  const {line,title,artist,album}=packet
  const text=line?.text||title
  const sub=!line?[artist,album].filter(Boolean).join(' · '):
    cfg.subtitle==='translation'?line.tr:cfg.subtitle==='romanization'?line.rom:''
  body.title=[title,[artist,album].filter(Boolean).join(' · '),line?.text,sub&&line?sub:''].filter(Boolean).join('\n')
  body.style.fontFamily=JSON.stringify(String(cfg.font).slice(0,128))+', "Microsoft YaHei UI", sans-serif'
  const size=Math.min(innerHeight,clamp(cfg.size,18,44),innerWidth)
  variable('size',size+'px')
  variable('shift',clamp(cfg.dy,-16,16)*2+'px')
  cover.hidden=!cfg.cover
  cover.style.visibility=!albumPage&&cfg.mouse==='art'?'hidden':'visible'
  if(albumPage){lyrics.hidden=true;return}
  lyrics.hidden=innerWidth<120
  const old=row?.el
  for(const e of Array.from(lyrics.children))if(e!==old)e.remove()
  const el=make(lyrics,'row')
  const font=Math.min(clamp(cfg.fontSize,11,22),innerHeight/(sub?2.32:1.25))
  const main=make(el,'main'),base=make(main,'base',text)
  main.style.fontSize=font+'px'
  const extra=sub?make(el,'sub',sub):null
  if(extra)extra.style.fontSize=Math.min(font*.84,Math.max(9,font*.78))+'px'
  const timed=cfg.mode==='karaoke'&&line?.parts.length>0
  const sung=timed?make(main,'sung',text):null
  if(timed)main.classList.add('timed')
  const range=document.createRange()
  function edge(n){
    if(!n)return 0
    range.setStart(base.firstChild,0)
    range.setEnd(base.firstChild,n)
    return range.getBoundingClientRect().width
  }
  const parts=timed?line.parts.map(p=>({...p,left:edge(p.from),right:edge(p.to)})):[]
  const room=lyrics.clientWidth
  row={el,main,sung,extra,parts,room,width:main.scrollWidth,subWidth:extra?.scrollWidth||0}
  if(transition&&old&&['slide','fade'].includes(cfg.mode)){
    const y=cfg.mode==='slide'?innerHeight:0
    const options={duration:190,easing:'ease-out',fill:'both'}
    old.animate([{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-'+y+'px)'}],options).onfinish=()=>old.remove()
    el.animate([{opacity:0,transform:'translateY('+y+'px)'},{opacity:1,transform:'translateY(0)'}],options)
  }else old?.remove()
  update()
}
function paint(stamp){
  raf=0
  if(hidden||!row||!packet?.line)return
  if(stamp&&stamp-last<1000/Number(cfg.fps)-1){raf=requestAnimationFrame(paint);return}
  last=stamp||0
  const {main,sung,extra,room,width,subWidth,parts}=row,{line,playing}=packet
  const t=packet.time+(playing?(Date.now()-packet.at)/1000:0)
  const fraction=clamp((t-line.start)/Math.max(.1,line.end-line.start))
  let edge=width*fraction
  if(sung){
    edge=0
    for(const p of parts){
      if(t<p.a)break
      edge=p.left+(p.right-p.left)*clamp((t-p.a)/(p.b-p.a))
      if(t<p.b)break
    }
    if(t>=line.end)edge=width
    sung.style.clipPath='inset(0 '+Math.max(0,width-edge)+'px 0 0)'
  }
  if(cfg.scroll){
    const shift=clamp(edge-room*.53,0,Math.max(0,width-room+2))
    main.style.transform='translateX(-'+shift+'px)'
    if(extra)extra.style.transform='translateX(-'+(Math.max(0,subWidth-room+2)*fraction)+'px)'
  }
  if(playing&&t<line.end&&(sung||(cfg.scroll&&Math.max(width,subWidth)>room)))raf=requestAnimationFrame(paint)
}
function update(){cancelAnimationFrame(raf);paint(0)}
window.astra.listen(p=>{
  if(p.kind==='hide'){hidden=true;clearTimeout(volumeTimer);volume.hidden=true;cancelAnimationFrame(raf);return}
  if(p.kind==='config'){cfg=p;palette();draw()}
  if(p.kind==='volume'&&!hidden&&cfg?.cover){
    volume.textContent=p.muted?'静音':p.percent+'%'
    volume.hidden=false
    clearTimeout(volumeTimer)
    volumeTimer=setTimeout(()=>{volume.hidden=true},900)
  }
  if(p.kind==='art'&&p.png!==art){
    art=p.png;tint=null;img.hidden=true;palette()
    if(art)img.src='data:image/png;base64,'+art
    else img.removeAttribute('src')
  }
  if(p.kind==='line'){
    const animate=!hidden&&packet?.id!==p.id&&packet?.title===p.title
    packet=p;hidden=false;draw(animate)
  }
  if(p.kind==='clock'&&packet){Object.assign(packet,p);update()}
})
addEventListener('resize',()=>draw())
function interactive(){return !hidden&&cfg&&(albumPage?cfg.mouse==='art'&&cfg.cover:cfg.mouse==='all')}
addEventListener('wheel',e=>{
  if(!interactive()||!e.deltaY)return
  e.preventDefault()
  window.astra.input(e.deltaY<0?'up':'down')
},{passive:false})
addEventListener('contextmenu',e=>e.preventDefault())
