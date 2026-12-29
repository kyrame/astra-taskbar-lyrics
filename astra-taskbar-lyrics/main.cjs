'use strict'
const {app,BrowserWindow}=require('electron')
const path=require('node:path')
const {fileURLToPath}=require('node:url')
const {createDisplay}=require('./display.cjs')
const {text,bound,prepare,active,keyOf}=require('./timing.cjs')
// Folia 的主窗口、遥控器和性能检测共用页面。主窗口只可能带有 splash 参数。
function findPlayer(){
  const entry=path.join(app.getAppPath(),'dist','index.html').toLowerCase()
  return BrowserWindow.getAllWindows().find(win=>{
    try{
      if(win.isDestroyed()||win.getParentWindow()||win.webContents.isDestroyed())return false
      const url=new URL(win.webContents.getURL())
      return url.protocol==='file:'&&fileURLToPath(url).toLowerCase()===entry&&
        [...url.searchParams.keys()].every(key=>key==='splash')
    }catch{return false}
  })
}
module.exports=function activate(api){
  if(process.platform!=='win32'||process.arch!=='x64'){api.log.warn('任务栏歌词仅支持 Windows x64');return}
  let stopped=false,hidden=false,cfg=null, track=null, list=[], lastIndex=-2, revision=0
  let lastClient=0,lastSnapshot=0,lastSend=0,lastSettings=''
  let opening,recheck
  function reveal(retry){
    if(stopped)return
    try{
      const win=findPlayer()
      if(!win){
        if(retry)api.log.warn('找不到 Folia 主窗口，未打开其他窗口。')
        return
      }
      if(retry&&win.isVisible()&&!win.isMinimized()&&win.isFocused())return
      const pinned=win.isAlwaysOnTop()
      if(win.isMinimized())win.restore()
      win.show()
      if(pinned&&!win.isAlwaysOnTop())win.setAlwaysOnTop(true)
      if(retry||pinned||win.isAlwaysOnTop())win.moveTop()
      else{
        // 非激活式歌词窗接收双击后，普通窗口可能仍排在当前应用后面。
        // 在同一轮内恢复普通层级，不更改用户保存的置顶设置。
        try{win.setAlwaysOnTop(true)}finally{win.setAlwaysOnTop(false)}
      }
      win.focus()
    }catch{
      if(retry)api.log.warn('无法唤起 Folia 主窗口，仍可单击控制播放。')
    }
  }
  function showPlayer(){
    clearImmediate(opening)
    clearTimeout(recheck)
    opening=setImmediate(()=>{
      if(stopped)return
      reveal(false)
      // 窗口可能正在重建或最小化动画尚未结束，复查时重新查找。
      recheck=setTimeout(()=>reveal(true),180)
    })
  }
  const display=createDisplay(api,op=>{
    if(stopped)return
    if(op==='show')showPlayer()
    else if(op==='hide'){hidden=true;render(true)}
    else if(['toggle','next','previous','up','down'].includes(op))api.rpc.send('action',op)
  })
  const send=display.send
  function update(p){
    if(!p||typeof p.key!=='string')return
    const changed=track?.key!==p.key
    if(changed){list=[];send({kind:'art',png:''})}
    if(changed||Array.isArray(p.lines)){
      list=prepare(p.lines);revision++
      lastIndex=-2
    }
    track={key:p.key,title:text(p.title),artist:text(p.artist),album:text(p.album),state:p.state,
      position:Number(p.position)||0,lag:bound(Number(p.lag)||0,-60,60),at:Number(p.at)||Date.now()}
    render(true)
  }
  function render(force){
    if(stopped)return
    const now=Date.now(), playing=track?.state==='playing'
    if(!cfg?.enabled||hidden||!track?.key||(!playing&&(cfg.hidePaused||track.state==='stopped'))){
      if(lastIndex!==-3){send({kind:'hide'});lastIndex=-3}
      return
    }
    const time=track.position+(playing?(now-track.at)/1000:0)+track.lag+(cfg.offset||0)/1000
    const i=active(list,time)
    if(i===lastIndex&&!force&&now-lastSend<3500)return
    lastSend=now
    const msg={kind:'clock',time,at:now,playing}
    if(i!==lastIndex){
      Object.assign(msg,{kind:'line',id:revision+'-'+i,title:track.title,artist:track.artist,album:track.album,
        line:list[i]||null})
      lastIndex=i
    }
    send(msg)
  }
  api.rpc.handle('config',v=>{
    if(!v||typeof v!=='object'||!['pass','art','all'].includes(v.mouse))return
    const s=JSON.stringify(v)
    if(lastSettings===s)return
    lastSettings=s;cfg=v
    send({...v,kind:'config'});lastIndex=-2;render(true)
  })
  api.rpc.handle('pulse',p=>{lastClient=Date.now();update(p)})
  api.rpc.handle('visibility',()=>{hidden=!hidden;render(true)})
  api.rpc.handle('volume',v=>{
    if(Number.isInteger(v?.percent)&&v.percent>=0&&v.percent<=100)
      send({kind:'volume',percent:v.percent,muted:v.muted===true})
  })
  api.rpc.handle('art',p=>{
    if(p?.key!==track?.key||typeof p.png!=='string'||p.png.length>100000||!p.png.startsWith('iVBORw0KGgo'))return
    send({kind:'art',png:p.png})
  })
  // 渲染器被节流时使用主进程的外推快照。正常播放只做二分查找。
  const timer=setInterval(()=>{
    const now=Date.now()
    if(cfg?.enabled&&!hidden&&now-lastClient>1800&&now-lastSnapshot>(track?.state==='playing'?1500:3500)){
      lastSnapshot=now
      const s=api.runtime.getPlaybackSnapshot()
      if(s){
        const key=keyOf(s.song)
        const replace=key!==track?.key||(!list.length&&s.lines?.length)
        update({key,title:s.song?.title,artist:s.song?.artist,album:s.song?.album,position:s.position,
          state:s.state,lag:key===track?.key?track.lag:0,lines:replace?s.lines:undefined,at:now})
      }
    }
    if(track?.state==='playing'&&cfg?.enabled&&!hidden)render(false)
  },40)
  api.onDispose(()=>{
    stopped=true;clearImmediate(opening);clearTimeout(recheck);clearInterval(timer);display.dispose()
  })
}
