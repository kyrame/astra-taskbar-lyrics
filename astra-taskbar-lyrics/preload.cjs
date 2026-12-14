'use strict'
const {ipcRenderer,contextBridge}=require('electron')
contextBridge.exposeInMainWorld('astra',{
  listen:fn=>{ipcRenderer.on('astra:frame',(_,data)=>fn(data))},
  input:op=>{if(op==='up'||op==='down')ipcRenderer.send('astra:input',op)}
})
