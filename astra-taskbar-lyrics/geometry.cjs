'use strict'
// 仅支持 Windows x64。COM 方法序号对应 Windows SDK 的 UIAutomationClient.h。
module.exports=function open(k){
  if(process.arch!=='x64'||process.platform!=='win32')throw Error('只支持 Windows x64')
  const user=k.load('user32.dll'), ole=k.load('ole32.dll'), oleaut=k.load('oleaut32.dll')
  const find=user.func('void *FindWindowW(str16,str16)')
  const child=user.func('void *FindWindowExW(void *,void *,str16,str16)')
  const getRect=user.func('int GetWindowRect(void *,void *)')
  const visible=user.func('int IsWindowVisible(void *)')
  const iconic=user.func('int IsIconic(void *)')
  const previous=user.func('uintptr_t GetWindow(uintptr_t,uint32_t)')
  const dpi=user.func('uint32_t GetDpiForWindow(void *)')
  const init=ole.func('int CoInitializeEx(void *,uint32_t)')
  const uninit=ole.func('void CoUninitialize()')
  const guid=ole.func('int CLSIDFromString(str16,void *)')
  const create=ole.func('int CoCreateInstance(void *, void *, uint32_t, void *, void *)')
  const free=oleaut.func('void SysFreeString(void *)')
  const clsName=user.func('int GetClassNameW(void *,void *,int)')
  const interval=user.func('uint32_t GetDoubleClickTime()')
  const read=k.load('advapi32.dll').func('int RegGetValueW(intptr_t,str16,str16,uint32_t,void *,void *,void *)')
  function light(){
    const data=Buffer.alloc(4),size=Buffer.alloc(4)
    size.writeUInt32LE(4)
    const key='Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'
    return read(-2147483647,key,'SystemUsesLightTheme',16,null,data,size)===0?!!data.readUInt32LE():null
  }
  const fg=user.func('void *GetForegroundWindow()')
  const readRect=b=>[0,4,8,12].map(i=>b.readInt32LE(i))
  function rect(h){
    const b=Buffer.alloc(16)
    return h&&getRect(h,b)?readRect(b):null
  }
  const cache=new Map()
  function check(hr,op){if(hr<0)throw Error(op+' 0x'+(hr>>>0).toString(16))}
  function method(p,index,types,...args){
    if(!p)throw Error('缺少 COM 对象')
    if(!cache.has(types))cache.set(types,k.proto('int AstraMethod'+cache.size+'(void *'+(types?','+types:'')+')'))
    const table=k.decode(p,'void *')
    const fn=k.decode(table,index*8,'void *')
    const hr=k.call(fn,cache.get(types),p,...args)
    check(hr,'UIA '+index)
  }
  const release=p=>{if(p)method(p,2,'')}
  function ptr(p,i,types='',...args){
    const b=Buffer.alloc(8)
    method(p,i,types?types+',void *':'void *',...args,b)
    return k.decode(b,'void *')
  }
  function word(p,i){
    const b=Buffer.alloc(4);method(p,i,'void *',b)
    return b.readInt32LE()
  }
  function str(p,i){
    const s=ptr(p,i)
    if(!s)return ''
    try{return k.decode.string16(s)}finally{free(s)}
  }
  function uuid(s){const b=Buffer.alloc(16);check(guid('{'+s+'}',b),'GUID');return b}
  let com=false,automation,request,all
  function close(){
    release(all);release(request);release(automation);all=request=automation=null
    if(com)uninit()
    com=false
  }
  function start(){
    check(init(null,0),'CoInitializeEx');com=true
    const b=Buffer.alloc(8)
    check(create(uuid('ff48dba4-60ef-4201-aa87-54103eef594e'),null,1,uuid('30cbe57d-d9d0-452a-ab13-7ac5ac4825ee'),b),'CoCreateInstance')
    automation=k.decode(b,'void *')
    request=ptr(automation,20)
    // 只缓存矩形、控件类型和类名，不读取按钮文字或应用标题。
    for(const prop of [30001,30003,30012])method(request,3,'int',prop)
    all=ptr(automation,21)
  }
  function measure(h,primary){
    const bar=rect(h)
    if(!bar)return null
    const tray=rect(child(h,null,'TrayNotifyWnd',null))
    let anchor=tray&&tray[0]>bar[0]&&tray[0]<bar[2]?tray[0]:bar[2]
    let edge=bar[0],buttons=[],root,items
    try{
      root=ptr(automation,6,'void *',h)
      items=ptr(root,8,'int,void *,void *',4,all,request)
      const count=word(items,3)
      for(let i=0;i<count&&i<800;i++){
        let e
        try{
          e=ptr(items,4,'int',i)
          const b=Buffer.alloc(16)
          method(e,75,'void *',b)
          const r=readRect(b)
          if(r[0]<bar[0]||r[2]>bar[2]+1||r[1]>=bar[3]||r[3]<=bar[1]||r[2]-r[0]<4)continue
          const cls=str(e,62),type=word(e,53)
          if(cls.startsWith('SystemTray.')||['TrayNotifyWnd','ClockButton','TrayClockWClass'].includes(cls)){
            if(r[0]>bar[0])anchor=Math.min(anchor,r[0])
          }else if([50000,50007,50011].includes(type)||cls.includes('TaskListButton'))buttons.push(r)
        }finally{release(e)}
      }
    }catch{
      // Explorer 刷新时缓存的控件可能失效，下一轮重新读。
      buttons=[]
    }finally{release(items);release(root)}
    for(const r of buttons){
      if(r[0]<anchor&&r[2]-r[0]<(bar[2]-bar[0])*.7)edge=Math.max(edge,r[2])
    }
    return {bar,primary,anchor,edge,dpi:dpi(h)||96,visible:!!visible(h),handle:h}
  }
  let cached=[]
  function measureAll(){
    let items=[],h=find('Shell_TrayWnd',null)
    if(h)items.push(measure(h,true))
    h=null
    while((h=child(null,h,'Shell_SecondaryTrayWnd',null))&&items.length<10)items.push(measure(h,false))
    cached=items.filter(Boolean)
  }
  // Windows 退出全屏时可能把任务栏放回歌词前面，两个窗口此时都仍然可见。
  // 从本屏歌词窗口向前检查，仅读取句柄，不查询其他窗口的内容。
  function coveredByBar(overlay,barId){
    let h=overlay
    for(let i=0;h&&i<128;i++){
      h=Number(previous(h,3)) // GW_HWNDPREV
      if(h===barId)return true
    }
    return false
  }
  function sample(refresh,overlays={}){
    if(refresh)measureAll()
    const bars=[]
    for(const {handle,...entry} of cached){
      const bar=rect(handle)
      if(!bar||!visible(handle)||bar[0]!==entry.bar[0]||bar[2]!==entry.bar[2])continue
      const barId=Number(k.address(handle))
      const covered=coveredByBar(overlays[barId],barId)
      bars.push({...entry,bar,visible:true,barId,covered})
    }
    const h=fg(),buf=Buffer.alloc(512)
    const cls=h?buf.toString('utf16le',0,2*clsName(h,buf,256)):''
    const front=!h||!visible(h)||iconic(h)||/^(Progman|WorkerW|Shell_TrayWnd|Shell_SecondaryTrayWnd)$/.test(cls)?null:rect(h)
    return {bars,front,light:light(),interval:interval()}
  }
  return {start,sample,close}
}
