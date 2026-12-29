'use strict'
const path=require('node:path')
const {app,screen,BrowserWindow,utilityProcess,Menu}=require('electron')
const {select,place,estimate}=require('./layout.cjs')
const {createMenu}=require('./menu.cjs')
function createDisplay(api,action){
  const windows=new Map()
  const menu=createMenu(Menu,action,message=>api.log.warn(message))
  let config,frame,art='',active=false,disposed=false,tick,idle,worker,scan
  let windowFailures=0,nextWindow=0
  let sent=0,refresh=0,retry=0,failures=0,compat=false,light=null,interval=500
  function publish(row,p){
    if(row.ready&&!row.win.isDestroyed())row.win.webContents.send('astra:frame',p)
    if(row.albumReady&&p.kind!=='clock'&&!row.album.isDestroyed())row.album.webContents.send('astra:frame',p)
  }
  function info(){return {...config,light,interval}}
  function replay(row){
    publish(row,info())
    publish(row,{kind:'art',png:art})
    publish(row,frame)
  }
  function raise(row){
    // 仅修复本屏的层级，不激活窗口，不打断用户当前的键盘操作。
    if(!row.win.isAlwaysOnTop())row.win.setAlwaysOnTop(true,'screen-saver')
    row.win.moveTop()
    if(row.albumReady)row.album.moveTop()
    row.nextRaise=Date.now()+650
  }
  function show(row){
    replay(row)
    row.win.showInactive()
    syncInput(row)
    raise(row)
  }
  // 每块屏幕独立计时。先清掉上一次手势，再执行可能改变焦点的操作。
  function cancel(row){
    clearTimeout(row.tap?.timer)
    row.tap=null
    row.down=null
    row.activation=null
  }
  function single(row,tap){
    if(row.tap!==tap)return
    clearTimeout(tap.timer)
    row.tap=null
    if(active&&row.visible&&tap.op!=='none')action(tap.op)
  }
  function bindInput(row,win){
    const wc=win.webContents
    const accepts=()=>active&&row.ready&&row.visible&&!win.isDestroyed()&&
      (win===row.win?config.mouse==='all':row.album===win&&row.albumReady&&config.mouse==='art'&&config.cover)
    // 窗口隐藏再显示后，Windows 有时只向 Electron 交付抬起事件。
    // WM_MOUSEACTIVATE 的高字记录了引起激活的原始按键，低字 1 表示客户区。
    // 只记录本窗口内的左键按下，不在这里执行操作，避免与正常按下重复。
    win.hookWindowMessage(0x0021,(_,lp)=>{
      if(!accepts())return
      const msg=lp.readUInt16LE(2)
      row.activation=null
      if(lp.readUInt16LE(0)!==1||(msg!==0x0201&&msg!==0x0203))return
      row.down=null
      row.activation={win,at:performance.now(),double:msg===0x0203}
    })
    function press(zone,at,double){
      const last=row.tap
      if(last&&last.zone===zone&&(double||at<=last.until)){
        cancel(row)
        action('show')
        return
      }
      if(last)single(row,last)
      row.down={zone,until:at+interval,op:zone==='cover'?'toggle':config.click}
    }
    wc.on('before-mouse-event',(_,m)=>{
      if((m.type!=='mouseDown'&&m.type!=='mouseUp')||!accepts())return
      const width=win===row.win?row.rect.width:Math.min(row.rect.width,Math.min(config.size,row.rect.height)+5)
      const inside=m.x>=0&&m.x<width&&m.y>=0&&m.y<row.rect.height
      // 右键和左键共用命中范围，但不读写彼此的手势状态。
      if(m.button!=='left'){
        if(m.button==='right'&&m.type==='mouseUp'&&inside)menu.open(row,win,accepts,config.cover?0:m.x)
        return
      }
      // 正常按下优先。只有同一窗口紧接着收到抬起时，才使用 Windows 记录补齐缺失的按下。
      const zone=win===row.album||(config.cover&&m.x<Math.min(row.rect.height,config.size)+5)?'cover':'text'
      const activation=row.activation
      row.activation=null
      if(m.type==='mouseDown'){
        row.down=null
        if(inside)press(zone,performance.now(),m.clickCount===2)
        return
      }
      if(inside&&!row.down&&activation?.win===win&&performance.now()-activation.at<=1000){
        press(zone,activation.at,activation.double)
      }
      const tap=row.down
      row.down=null
      if(!inside||tap?.zone!==zone)return
      row.tap=tap
      tap.timer=setTimeout(()=>single(row,tap),Math.max(0,tap.until-performance.now())+12)
    })
    let lastWheel=-Infinity
    // Windows 可能将滚轮直接交给顶层窗口，页面收到同一次滚动时跳过重复处理。
    win.hookWindowMessage(0x020a,(wp,lp)=>{
      if(!accepts())return
      const delta=wp.readInt16LE(2),b=win.getBounds()
      const p=screen.screenToDipPoint({x:lp.readInt16LE(0),y:lp.readInt16LE(2)})
      if(!delta||p.x<b.x||p.x>=b.x+b.width||p.y<b.y||p.y>=b.y+b.height)return
      lastWheel=performance.now()
      const steps=Math.min(34,Math.max(1,Math.round(Math.abs(delta)/120)))
      for(let i=0;i<steps;i++)action(delta>0?'up':'down')
    })
    wc.ipc.on('astra:input',(e,op)=>{
      if(!accepts()||e.senderFrame!==wc.mainFrame)return
      if((op==='up'||op==='down')&&performance.now()-lastWheel>300)action(op)
    })
  }
  function page(rect,parent){
    const win=new BrowserWindow({...rect,parent,show:false,frame:false,transparent:true,hasShadow:false,
      title:parent?'Astra 任务栏封面':'Astra 任务栏歌词',skipTaskbar:true,focusable:false,resizable:false,movable:false,
      fullscreenable:false,backgroundColor:'#00000000',webPreferences:{preload:path.join(__dirname,'preload.cjs'),
        sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
    win.setAlwaysOnTop(true,'screen-saver')
    const wc=win.webContents
    wc.setWindowOpenHandler(()=>({action:'deny'}))
    wc.on('will-navigate',e=>e.preventDefault())
    wc.on('will-attach-webview',e=>e.preventDefault())
    return win
  }
  function removeAlbum(row){
    const win=row.album
    row.album=null
    row.albumReady=false
    if(win&&!win.isDestroyed())win.destroy()
  }
  function syncInput(row){
    const ignore=config.mouse!=='all'
    if(row.ignore!==ignore){
      row.win.setIgnoreMouseEvents(ignore)
      row.ignore=ignore
    }
    if(config.mouse!=='art'||!config.cover){
      if(row.album)removeAlbum(row)
      return
    }
    // 仅封面模式下，歌词页面始终穿透。小窗口直接显示专辑图片和音量。
    const b=row.rect,rect={...b,width:Math.min(b.width,Math.min(b.height,config.size)+5)}
    if(!row.album){
      const win=page(rect,row.win)
      row.album=win
      row.albumRect=null
      bindInput(row,win)
      win.once('closed',()=>{
        if(row.album===win){menu.close(row);row.album=null;row.albumReady=false;cancel(row)}
      })
      const broken=()=>{if(row.album===win)row.broken()}
      win.webContents.on('render-process-gone',broken)
      win.loadFile(path.join(__dirname,'overlay.html'),{query:{album:'1'}}).then(()=>{
        if(row.album!==win||win.isDestroyed())return
        row.albumReady=true
        if(active&&row.visible){
          replay(row)
          win.showInactive()
        }
      }).catch(broken)
    }
    const key=JSON.stringify([rect,row.scale])
    if(row.albumRect!==key){
      row.album.setBounds(rect,false)
      // 系统有最小窗口宽度，窄封面需裁掉多余的区域，避免挡住歌词。
      const clip=row.album.getBounds().width>rect.width
      if(clip||row.clipped)row.album.setShape(clip?[{x:0,y:0,width:rect.width,height:rect.height}]:[])
      row.clipped=clip
      row.albumRect=key
    }
    if(row.albumReady&&!row.album.isVisible())row.album.showInactive()
  }
  function create(id,rect){
    const win=page(rect,null),wc=win.webContents
    const row={win,rect,ready:false,ignore:true,broken}
    windows.set(id,row)
    win.setIgnoreMouseEvents(true)
    bindInput(row,win)
    win.on('closed',()=>{
      menu.close(row)
      cancel(row)
      removeAlbum(row)
      if(windows.get(id)===row)windows.delete(id)
    })
    function broken(){
      if(win.isDestroyed())return
      nextWindow=Date.now()+1500*++windowFailures
      win.destroy()
      if(windowFailures>=3)api.log.warn('歌词窗口反复异常退出，请检查模组文件后重新启用。')
    }
    wc.on('render-process-gone',broken)
    win.loadFile(path.join(__dirname,'overlay.html')).then(()=>{
      if(win.isDestroyed())return
      row.ready=true
      if(active&&row.visible)show(row)
    }).catch(broken)
    return row
  }
  function hide(row){
    if(row.visible){
      row.visible=false
      menu.close(row)
      cancel(row)
      row.album?.hide()
      publish(row,{kind:'hide'})
      row.win.hide()
    }
  }
  function position(){
    if(!active||!scan)return
    const primary=screen.getPrimaryDisplay().id
    const physical=r=>screen.dipToScreenRect(null,r)
    const displays=screen.getAllDisplays().map(s=>({id:s.id,primary:s.id===primary,
      bounds:physical(s.bounds),workArea:physical(s.workArea),scaleFactor:s.scaleFactor}))
    const selected=select(displays,config.monitor)
    for(const [id,row] of windows)if(!selected.some(s=>s.id===id))row.win.destroy()
    for(const s of selected){
      const b=compat?estimate(s):scan.bars.find(b=>b.primary===s.primary&&
        (b.primary||(Math.abs(b.bar[0]-s.bounds.x)<8&&b.bar[1]>=s.bounds.y-8&&b.bar[1]<s.bounds.y+s.bounds.height)))
      const target=place(s,b,scan.front,config)
      let row=windows.get(s.id)
      if(!target){if(row)hide(row);continue}
      const rect=screen.screenToDipRect(null,target)
      if(!row){
        if(windowFailures>=3||Date.now()<nextWindow)continue
        row=create(s.id,rect)
      }
      row.barId=b.barId
      row.scale=s.scaleFactor
      row.topBar=target.y<s.bounds.y+s.bounds.height/2
      if(!row.visible||JSON.stringify(rect)!==JSON.stringify(row.rect)){
        row.win.setBounds(rect,false)
        row.rect=row.win.getBounds()
      }
      if(!row.visible||(row.ready&&!row.win.isVisible())){
        row.visible=true
        if(row.ready)show(row)
      }else if(row.ready){
        syncInput(row)
        if(b.covered&&Date.now()>=row.nextRaise)raise(row)
      }
    }
  }
  function retire(){
    const w=worker
    worker=null;sent=0;refresh=0
    if(!w)return
    try{w.postMessage('quit')}catch{}
    const watchdog=setTimeout(()=>{if(w.pid)w.kill()},1000)
    watchdog.unref()
    w.once('exit',()=>clearTimeout(watchdog))
  }
  function failed(){
    retire()
    scan=null
    for(const row of windows.values())hide(row)
    if(++failures>=3){
      compat=true;scan={}
      api.log.warn('无法读取系统托盘，已按工作区估算位置。自动避让和全屏检测受限。')
      position()
    }else retry=Date.now()+1000
  }
  function start(){
    let w
    try{
      w=utilityProcess.fork(path.join(__dirname,'scan.cjs'),[app.getAppPath()],
        {serviceName:'Astra 任务栏定位',stdio:'ignore'})
    }catch{return failed()}
    worker=w
    w.once('exit',()=>{if(worker===w)failed()})
    w.on('message',v=>{
      if(w!==worker||disposed)return
      if(v.warning){api.log.warn(v.warning);return}
      if(v.failed||!Array.isArray(v.bars))return failed()
      failures=0;sent=0;scan=v
      if(light!==v.light||interval!==v.interval){
        light=v.light;interval=v.interval
        for(const row of windows.values())publish(row,info())
      }
      position()
    })
  }
  function check(){
    if(!active)return
    const now=Date.now()
    if(compat){position();return}
    if(!worker&&now>=retry)start()
    if(!worker)return
    if(sent){if(now-sent>5000)failed();return}
    const heavy=now-refresh>=1150
    if(heavy)refresh=now
    sent=now
    const overlays={}
    for(const row of windows.values()){
      if(row.barId&&row.ready&&row.visible&&!row.win.isDestroyed()){
        overlays[row.barId]=Number(row.win.getNativeWindowHandle().readBigUInt64LE())
      }
    }
    try{worker.postMessage({refresh:heavy,overlays})}catch{failed()}
  }
  function close(){
    menu.close()
    clearInterval(tick);clearTimeout(idle)
    retire()
    for(const row of windows.values())row.win.destroy()
    scan=null;compat=false;failures=retry=0
  }
  function send(p){
    if(disposed)return
    if(p.kind==='hide'){
      if(!active)return
      active=false;clearInterval(tick)
      for(const row of windows.values())hide(row)
      idle=setTimeout(close,15000)
      return
    }
    if(p.kind==='config'){
      const reset=config?.mouse!==p.mouse||config?.cover!==p.cover
      config=p;p=info()
      if(reset){
        menu.close()
        for(const row of windows.values())cancel(row)
      }
      if(config.enabled)position()
    }
    if(p.kind==='art')art=p.png
    if(p.kind==='line'||p.kind==='clock'){
      frame=p.kind==='line'?p:{...frame,...p,kind:'line'}
      if(!active){
        active=true;clearTimeout(idle);refresh=0
        tick=setInterval(check,240)
        check()
        return
      }
    }
    for(const row of windows.values())if(row.visible)publish(row,p)
  }
  return {send,dispose(){disposed=true;active=false;close()}}
}
module.exports={createDisplay}
