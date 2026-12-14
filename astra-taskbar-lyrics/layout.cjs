'use strict'
const {bound}=require('./timing.cjs')
function select(screens,monitor){
  const sorted=screens.slice().sort((a,b)=>Number(b.primary)-Number(a.primary)||a.bounds.x-b.bounds.x||a.bounds.y-b.bounds.y)
  if(monitor==='all')return sorted
  if(monitor==='second'||monitor==='third')return sorted.filter(s=>!s.primary).slice(monitor==='second'?0:1,monitor==='second'?1:2)
  return sorted.filter(s=>s.primary)
}
// 先在物理像素内避让，最后把结果转换成 Electron 的逻辑坐标。
function place(s,b,front,c){
  const {x,y,width,height}=s.bounds
  if(!b?.visible)return null
  const [l,t,r,bottom]=b.bar,h=bottom-t,d=b.dpi/96
  if(h<16||h>r-l||Math.min(bottom,y+height)-Math.max(t,y)<h*.85)return null
  if(c.hideFull&&front&&front[0]<=x+1&&front[1]<=y+1&&front[2]>=x+width-1&&front[3]>=y+height-1)return null
  const anchor=b.anchor>l&&b.anchor<r?b.anchor:r-Math.round((s.primary?360:120)*d)
  const edge=b.edge>l?b.edge:l+Math.round((r-l)*.6)
  const right=anchor+Math.min(0,Math.round((bound(c.dx,-500,80)-bound(c.gap,0,80))*d))
  let w=Math.min(Math.round(bound(c.width,160,500)*d),right-(c.avoid?edge+Math.round(6*d):l))
  if(!Number.isFinite(w)||w<48*d||(!c.cover&&w<120*d))return null
  if(w<120*d)w=Math.min(Math.round(bound(c.size,18,44)*d),h)
  return {x:right-w,y:t,width:w,height:h}
}
function estimate(s){
  const {x,y,width,height}=s.bounds,a=s.workArea
  const top=a.y-y,bottom=y+height-a.y-a.height
  const h=Math.max(top,bottom)
  if(h<16||h>180*s.scaleFactor)return null
  const t=top>bottom?y:y+height-h
  return {visible:true,bar:[x,t,x+width,t+h],dpi:s.scaleFactor*96}
}
module.exports={select,place,estimate}
