const label = s => ({ 'zh-CN': s, en: s })
const field = (key, title, type, defaultValue, attrs) => ({key,label:label(title),type,defaultValue,...attrs})
const toggle = (k,t,d=false) => field(k,t,'boolean',d)
const slider = (k,t,d,min,max,step=1) => field(k,t,'number',d,{min,max,step})
const choice = (k,t,d,opts) => field(k,t,'select',d,{options:Object.entries(opts).map(([value,s])=>({value,label:label(s)}))})
export const schema = [
  toggle('enabled','显示任务栏歌词',true),
  toggle('cover','显示专辑封面',true),
  choice('subtitle','第二行','off',{off:'单行',translation:'翻译',romanization:'罗马音'}),
  choice('mode','歌词动画','karaoke',{karaoke:'逐字高亮',fade:'淡入淡出',slide:'上下滚动',plain:'直接切换'}),
  toggle('scroll','长句跟随演唱进度滚动',true),
  toggle('hidePaused','暂停时隐藏'),
  toggle('hideFull','全屏时隐藏',true),
  choice('mouse','鼠标交互','pass',{pass:'完全穿透',art:'仅封面接收操作',all:'整个组件接收操作'}),
  choice('click','单击歌词时','none',{none:'无操作',toggle:'播放或暂停',show:'打开 Folia',next:'下一首'}),
  slider('width','最大宽度',300,160,500,5),
  slider('size','封面尺寸',32,18,44),
  slider('fontSize','歌词字号',15,11,22),
  field('font','字体名称','text','Microsoft YaHei UI'),
  choice('theme','文字配色','auto',{auto:'跟随 Windows',light:'浅色文字',dark:'深色文字',custom:'自定义'}),
  field('ink','自定义文字色','color','#ffffff'),
  choice('accentMode','已唱部分','album',{album:'封面取色',ink:'正文颜色',custom:'自定义'}),
  field('accent','自定义高亮色','color','#56c5ff'),
  choice('monitor','显示器','primary',{primary:'主显示器',all:'所有带任务栏的屏幕',second:'第一块副屏',third:'第二块副屏'}),
  toggle('avoid','自动避让任务栏按钮',true),
  slider('gap','距托盘间距',8,0,80),
  slider('dx','水平微调',0,-500,80),
  slider('dy','垂直微调',0,-16,16),
  slider('offset','歌词偏移（毫秒，正数提前）',0,-5000,5000,25),
  choice('fps','动画帧率上限','30',{'30':'30 FPS','60':'60 FPS'})
]
const groups=[['显示与播放',0],['鼠标操作',6],['排版与配色',8],['位置与同步',16]]
for(const [index,field] of schema.entries())field.group=label(groups.filter(([,start])=>index>=start).at(-1)[0])
export const keyOf = s => s ? JSON.stringify([s.source,s.id,s.title,s.artist,s.album]) : ''
const clean = s => String(s??'').replace(/\s+/g,' ').trim().toLowerCase()

// 只向歌词窗口发送缩略图。临时地址始终在创建它的渲染进程中解码。
async function thumbnail(src) {
  const im = new Image()
  im.crossOrigin='anonymous'
  im.referrerPolicy='no-referrer'
  im.src=src
  await im.decode()
  const c=document.createElement('canvas')
  c.width=c.height=96
  const w=im.naturalWidth,h=im.naturalHeight,n=Math.min(w,h)
  c.getContext('2d').drawImage(im,(w-n)/2,(h-n)/2,n,n,0,0,96,96)
  return c.toDataURL('image/png').split(',')[1]
}
export default function activate(f) {
  if(f.env.context!=='main')return
  let dead=false, stage=null, lastKey=null, lastLines=null, art='', waiting='', serial=0, lag=0, latestTick=0
  let refresh=true, failedUntil=0, lastPulse=0, lastState='', lastArtCheck=0
  const none=Object.freeze([])
  const call=(op,data)=>f.rpc.call(op,data).catch(()=>{refresh=true})
  const panel=f.registries.settingsSections.register({
    id:'appearance',label:label('任务栏歌词'),settings:schema,
    description:label('默认鼠标穿透。启用交互后，单击封面播放或暂停，双击唤起 Folia，滚轮调音量，右键打开菜单。临时隐藏后可从命令面板恢复。')
  })
  const config=()=>call('config',panel.settings.get())
  panel.settings.onChange(config)
  config()
  f.registries.commands.register({id:'visibility',label:label('临时隐藏或显示任务栏歌词'),globalShortcut:true,run:()=>call('visibility')})
  f.registries.commands.register({id:'defaults',label:label('恢复任务栏歌词默认设置'),run:()=>panel.settings.reset()})
  // 冷启动时界面可能先于播放器挂载。只处理这两个明确的暂未就绪状态。
  const notReady=e=>e?.message==='playback-unavailable-in-main-context'||e?.message==='lyrics-unavailable-in-main-context'
  function control(op){
    if(op==='up'||op==='down'){
      const {volume,muted}=f.playback.getVolume()
      if(muted&&op==='up')f.playback.setMuted(false)
      const percent=Math.round(volume*100)+(op==='up'?3:-3)
      f.playback.setVolume(Math.min(100,Math.max(0,percent))/100)
      const current=f.playback.getVolume()
      call('volume',{percent:Math.round(current.volume*100),muted:current.muted})
    } else if(['toggle','next','previous'].includes(op))f.playback[op]()
  }
  f.rpc.on('action',op=>{
    if(dead)return
    try{control(op)}catch(e){if(!notReady(e))throw e}
  })
  function covers(song,key,ctx){
    const now=Date.now()
    if(!song||!panel.settings.get().enabled||!panel.settings.get().cover||now<failedUntil||now-lastArtCheck<750)return
    lastArtCheck=now
    const choices=[]
    if(ctx?.getCoverUrl())choices.push(ctx.getCoverUrl())
    const meta=globalThis.navigator?.mediaSession?.metadata
    if(meta&&clean(meta.title)===clean(song.title)&&(!meta.artist||!song.artist||clean(meta.artist)===clean(song.artist)))
      choices.push(...Array.from(meta.artwork??[],a=>a.src))
    try{const u=f.omni?.describeSong(song)?.coverUrl;if(u)choices.push(u)}catch{}
    const urls=[...new Set(choices.filter(u=>typeof u==='string'&&u.length))]
    if(!urls.length||art===urls[0]||waiting===urls[0])return
    waiting=urls[0]
    const id=++serial
    ;(async()=>{
      for(const url of urls){
        if(dead||id!==serial)return
        if(art===url){failedUntil=Date.now()+15000;break}
        try{
          const png=await thumbnail(url)
          if(!dead&&id===serial&&lastKey===key&&png){
            await call('art',{key,png})
            if(id===serial&&!refresh)art=url
          }
          break
        }catch{}
      }
      if(id===serial){waiting='';if(!art)failedUntil=Date.now()+10000}
    })()
  }
  function sync(force=false,seek){
    if(dead)return
    let p,current
    try{
      p=f.playback.getState()
      current=f.lyrics.getLines()
    }catch(e){
      if(!notReady(e))throw e
      refresh=true
      return
    }
    const s=p.song,key=keyOf(s),now=Date.now(),changed=key!==lastKey
    if(changed){lastKey=key;serial++;art=waiting='';failedUntil=lastArtCheck=0;lag=0;lastLines=null}
    const ctx=stage&&s&&(!stage.song?.title||stage.song.title===s.title)&&
      (stage.seed==null||s.id==null||String(stage.seed)===String(s.id))?stage:null
    if(ctx&&!ctx.isPaused()&&p.state==='playing'&&now-latestTick<250){
      const diff=ctx.lyricTime.get()-p.position
      if(Number.isFinite(diff)&&Math.abs(diff)<60)lag=diff
    }
    const lines=current?.length?current:none
    const replace=changed||refresh||lines!==lastLines
    if(replace||force||p.state!==lastState||now-lastPulse>=(p.state==='playing'?450:4000)){
      const packet={key,title:s?.title,artist:s?.artist,album:s?.album,state:p.state,position:Number.isFinite(seek)?seek:p.position,lag,at:now}
      if(replace){packet.lines=lines;lastLines=lines;refresh=false}
      lastPulse=now;lastState=p.state
      call('pulse',packet)
    }
    covers(s,key,ctx)
  }
  f.registries.stageLayers.register({
    id:'clock',slot:'app.overlay',interactive:false,
    mount(_,ctx){
      stage=ctx;lastArtCheck=0
      ctx.onLyricTime(()=>{latestTick=Date.now()})
      let url=ctx.getCoverUrl()
      ctx.onChange(()=>{if(url!==ctx.getCoverUrl()){url=ctx.getCoverUrl();failedUntil=lastArtCheck=0}})
      return ()=>{if(stage===ctx)stage=null}
    }
  })
  for(const e of ['playback.songChanged','playback.stateChanged','playback.seeked','lyrics.loaded'])
    f.events.on(e,payload=>{
      if(e==='lyrics.loaded')refresh=true
      const seek=e==='playback.seeked'?payload?.position:undefined
      queueMicrotask(()=>sync(true,seek))
    })
  f.every(250,()=>sync())
  f.every(12000,config)
  sync(true)
  return ()=>{dead=true;serial++}
}
