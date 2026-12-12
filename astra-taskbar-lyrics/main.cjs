'use strict'
const path=require('node:path')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {text,bound,prepare,active,keyOf}=require('./timing.cjs')
module.exports=function activate(api){
  if(process.platform!=='win32'){api.log.warn('任务栏歌词仅支持 Windows');return}
  let proc, stopped=false,hidden=false,cfg=null, track=null, list=[], lastIndex=-2, picture='', revision=0
  let idle=null,launchedAt=0,lastClient=0, lastSnapshot=0, retry=0, failures=0, lastSend=0, lastSettings=''
  const send=o=>{
    if(proc?.stdin.writable&&!proc.stdin.destroyed)proc.stdin.write(JSON.stringify(o)+'\n')
  }
  function closeDisplay(){
    const child=proc;proc=null
    if(child){
      if(child.stdin.writable)child.stdin.end('{"kind":"quit"}\n')
      setTimeout(()=>{if(child.exitCode===null&&!child.killed)child.kill()},1200).unref()
    }
  }
  function launch(){
    if(proc||stopped||Date.now()<retry||failures>=4)return
    const child=spawn(path.join(__dirname,'AstraLyrics.exe'),[],{cwd:__dirname,windowsHide:true,stdio:['pipe','pipe','ignore']})
    proc=child;launchedAt=Date.now()
    child.stdin.on('error',()=>{})
    child.on('error',()=>api.log.warn('无法启动任务栏显示程序，请检查模组目录中的 AstraLyrics.exe'))
    child.once('close',()=>{
      if(proc!==child)return
      proc=null;failures=Date.now()-launchedAt>30000?1:failures+1;retry=Date.now()+1500*failures
      if(failures>=4)api.log.warn('显示程序多次退出，已停止重试。请重载模组。')
    })
    createInterface({input:child.stdout}).on('line',op=>{
      if(stopped||proc!==child)return
      if(op==='ready')return
      if(op==='hide'){hidden=true;render(true);return}
      if(op==='show'){
        try{
          const wins=require('electron').BrowserWindow.getAllWindows()
          const win=wins.find(w=>!w.isDestroyed()&&/\/index\.html(?:[?#]|$)/i.test(w.webContents.getURL()))||
            wins.filter(w=>!w.isDestroyed()&&!w.getParentWindow()).sort((a,b)=>a.id-b.id)[0]
          if(win){if(win.isMinimized())win.restore();win.show();win.focus()}
        }catch{api.log.warn('未能恢复 Folia 窗口')}
      }else if(['toggle','next','previous','up','down'].includes(op))api.rpc.send('action',op)
    })
    send({kind:'config',...cfg})
    if(picture)send({kind:'art',png:picture})
    lastIndex=-2
  }
  function update(p){
    if(!p||typeof p.key!=='string')return
    const changed=track?.key!==p.key
    if(changed){list=[];picture='';send({kind:'art',png:''})}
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
      if(proc&&!idle)idle=setTimeout(()=>{idle=null;if(lastIndex===-3)closeDisplay()},15000)
      return
    }
    if(idle){clearTimeout(idle);idle=null}
    launch()
    if(!proc)return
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
    if(!v)return
    const s=JSON.stringify(v)
    if(lastSettings===s)return
    lastSettings=s;cfg=v
    send({kind:'config',...v});lastIndex=-2;render(true)
  })
  api.rpc.handle('pulse',p=>{lastClient=Date.now();update(p)})
  api.rpc.handle('visibility',()=>{hidden=!hidden;render(true)})
  api.rpc.handle('art',p=>{
    if(p?.key!==track?.key||typeof p.png!=='string'||p.png.length>100000||!p.png.startsWith('iVBORw0KGgo'))return
    picture=p.png;send({kind:'art',png:picture})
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
    if(track&&cfg?.enabled&&!hidden&&(track.state==='playing'||(!proc&&track.key&&track.state==='paused'&&!cfg.hidePaused)))render(false)
  },40)
  api.onDispose(()=>{
    stopped=true;clearInterval(timer);clearTimeout(idle)
    closeDisplay()
  })
}
