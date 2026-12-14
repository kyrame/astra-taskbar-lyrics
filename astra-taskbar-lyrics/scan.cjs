'use strict'
// 任务栏无障碍查询可能阻塞，放到 Electron 的独立工具进程中执行。
const port=process.parentPort
const path=require('node:path')
let native
try{
  const k=require(path.join(process.argv[2],'node_modules','koffi'))
  native=require('./geometry.cjs')(k)
  try{native.start()}catch{native.close();port.postMessage({warning:'无法使用 UI Automation，已改用任务栏窗口边界。'})}
  port.on('message',({data})=>{
    if(data==='quit'){native.close();process.exit(0)}
    // 更新文件后播放器可能尚未重启，兼容 2.0.0 主进程的请求。
    try{port.postMessage(native.sample(data==='refresh'||data.refresh,data.overlays))}
    catch{port.postMessage({failed:true})}
  })
}catch{port.postMessage({failed:true})}
