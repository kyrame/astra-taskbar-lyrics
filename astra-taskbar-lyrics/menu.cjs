'use strict'

const items=[
  ['打开 Folia','show'],
  ['播放 / 暂停','toggle'],
  ['上一首','previous'],
  ['下一首','next'],
  ['临时隐藏歌词','hide']
]

// 同时只保留一份菜单。菜单开关不影响封面按键和滚轮的判定。
function createMenu(Menu,action,warn){
  let current=null
  function close(row){
    const entry=current
    if(!entry||(row&&entry.row!==row))return
    current=null
    entry.cancelled=true
    clearImmediate(entry.pending)
    if(entry.menu&&!entry.win.isDestroyed())entry.menu.closePopup(entry.win)
  }
  function open(row,win,accepts,x){
    close()
    const entry={row,win}
    current=entry
    // 先让 Chromium 完整处理右键抬起，避免菜单捕获本次鼠标消息。
    entry.pending=setImmediate(()=>{
      if(current!==entry)return
      if(!accepts()){close();return}
      const release=()=>{
        // Windows 可能在下一次点击后才回调。这里只释放本次菜单引用。
        if(current===entry)current=null
      }
      try{
        entry.menu=Menu.buildFromTemplate(items.map(([label,op])=>({
          label,click:()=>{
            if(entry.cancelled||!accepts())return
            release()
            action(op)
          }
        })))
        // Electron 会加上窗口原点。以封面左边缘为准，沿任务栏靠桌面的一侧弹出。
        entry.menu.popup({window:win,x:Math.round(x),y:row.topBar?row.rect.height:0,callback:release})
      }catch{
        release()
        warn('无法打开任务栏歌词菜单。')
      }
    })
  }
  return {open,close}
}
module.exports={createMenu}
