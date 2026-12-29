import {strict as assert} from 'node:assert'
import client,{schema,keyOf} from './astra-taskbar-lyrics/client.mjs'
import timing from './astra-taskbar-lyrics/timing.cjs'
import layout from "./astra-taskbar-lyrics/layout.cjs"
import menu from './astra-taskbar-lyrics/menu.cjs'
const defaults=Object.fromEntries(schema.map(s=>[s.key,s.defaultValue]))
assert.equal(Object.keys(defaults).length,schema.length)
for(const s of schema){
  if(s.type==='number')assert.ok(s.min<=s.defaultValue&&s.max>=s.defaultValue)
  if(s.type==='select')assert.ok(s.options.some(o=>o.value===s.defaultValue))
}
const song={source:'local',title:'测试',artist:'演唱者',album:'样例',id:'1'}
const lines=[{startTime:2,endTime:5,fullText:'你好 世界',translation:'Hello world',romanization:'ni hao',
  words:[{text:'你好',startTime:2,endTime:3,syllables:[{text:'你',startTime:2,endTime:2.5},{text:'好',startTime:2.5,endTime:3}]},{text:'世界',startTime:3,endTime:5}]},
  {startTime:5,endTime:8,fullText:'再见',alternateTexts:[{role:'translation',text:'Bye'}]}]
const track=timing.prepare([...lines].reverse())
assert.equal(timing.keyOf(song),keyOf(song))
assert.deepEqual(track[0].parts.map(p=>p.from),[0,1,3])
assert.equal(track[1].tr,'Bye')
assert.deepEqual([0,1.99,2,4.99,5,8.9,99].map(t=>timing.active(track,t)),[-1,-1,0,0,1,-1,-1])
assert.equal(timing.prepare([{fullText:'   ',startTime:0}]).length,0)
assert.deepEqual(timing.prepare([{fullText:'纯逐行',startTime:0,endTime:1,words:[{text:'纯逐行',startTime:0,endTime:1}]}])[0].parts,[])
for(const gap of [0.01,0.7,0.71,1.5,4,30,120]){
  const next=5+gap
  const spaced=timing.prepare([
    {...lines[1],startTime:next,endTime:next+3},
    {startTime:5,fullText:'  '},
    {...lines[0],renderHints:{renderEndTime:5.1}}
  ])
  assert.deepEqual([1.99,2,5,5+gap/2,next-.001,next,next+3.71,5.001].map(t=>timing.active(spaced,t)),
    [-1,0,0,0,0,1,-1,0])
  assert.equal(spaced[0].end,5)
  assert.equal(spaced[0].parts.at(-1).b,5)
  assert.equal(spaced[0].tr,'Hello world')
}
assert.equal(timing.active([],50),-1)
const missingEnd=timing.prepare([{startTime:1,fullText:'第一句'},{startTime:25,fullText:'第二句'}])
assert.equal(missingEnd[0].end,7)
assert.equal(timing.active(missingEnd,24.99),0)
assert.equal(timing.active(missingEnd,25),1)
console.log('时间轴、音节、翻译、间奏、设置默认值通过')

const s={primary:true,bounds:{x:0,y:0,width:1920,height:1080},workArea:{x:0,y:0,width:1920,height:1032},scaleFactor:1}
const b={visible:true,dpi:96,bar:[0,1032,1920,1080],anchor:1571,edge:407}
const place=(delta={},config={},screen=s,front=null)=>layout.place(screen,{...b,...delta},front,{...defaults,...config})
assert.deepEqual(place(),{x:1263,y:1032,width:300,height:48})
assert.equal(place({edge:1347}).width,210)
assert.equal(place({edge:1500}).width,32)
assert.equal(place({edge:1500},{cover:false}),null)
assert.equal(place({edge:1528}),null)
assert.equal(place({edge:1528},{avoid:false}).width,300)
assert.equal(place({visible:false}),null)
assert.equal(place({bar:[0,1078,1920,1126]}),null)
assert.equal(place({}, {},s,[0,0,1920,1080]),null)
assert.ok(place({}, {hideFull:false},s,[0,0,1920,1080]))
assert.equal(place({}, {dx:80}).x,1271)
assert.equal(place({}, {dx:-100,gap:20}).x,1151)
assert.deepEqual(layout.estimate(s).bar,b.bar)
assert.equal(layout.estimate({...s,workArea:s.bounds}),null)
const s2={primary:false,bounds:{x:-2560,y:0,width:2560,height:1440}},s3={primary:false,bounds:{x:1920,y:0,width:1920,height:1080}}
assert.deepEqual(layout.select([s3,s,s2],'all'),[s,s2,s3])
assert.deepEqual(layout.select([s3,s,s2],'third'),[s3])
assert.deepEqual(layout.select([s3,s,s2],'second'),[s2])
assert.deepEqual(layout.select([s3,s,s2],'primary'),[s])
assert.deepEqual(place({dpi:144,bar:[-2560,1368,0,1440],anchor:-300,edge:-1400},{},s2),{x:-762,y:1368,width:450,height:72})
console.log('位置、按钮避让、缩放、副屏、全屏、自动隐藏与降级通过')
let settings={...defaults},events={},commands={},packets=[],actions={},change,stage,tick,volume=.55,muted=true,op=''
let state={song,state:'playing',position:2.5}
const off=client({env:{context:'main'},
  playback:{getState:()=>state,getVolume:()=>({volume,muted}),setVolume:v=>volume=v,setMuted:x=>muted=x,
    toggle:()=>op='toggle',previous:()=>op='previous',next:()=>op='next'},
  events:{on:(e,f)=>events[e]=f},lyrics:{getLines:()=>lines},
  registries:{settingsSections:{register:()=>({settings:{get:()=>settings,onChange:f=>change=f,reset:()=>{settings=defaults;change()}}})},
    stageLayers:{register:s=>stage=s},commands:{register:c=>commands[c.id]=c.run}},
  every:(ms,fn)=>{if(ms===250)tick=fn},rpc:{call:async(k,p)=>packets.push([k,p]),on:(k,f)=>actions[k]=f}})
assert.equal(schema.length,24)
assert.equal(packets.at(-1)[1].lines,lines)
let notify
const unmount=stage.mount(null,{seed:1,song,lyricTime:{get:()=>2.85},getCoverUrl:()=>null,
  onChange:()=>{},onLyricTime:f=>notify=f,isPaused:()=>false})
notify()
events['playback.seeked']({position:5.1})
await new Promise(resolve=>setImmediate(resolve))
assert.equal(packets.at(-1)[1].position,5.1)
assert.ok(Math.abs(packets.at(-1)[1].lag-.35)<.01)
assert.equal(packets.at(-1)[1].lines,undefined)
unmount()
for(const method of ['previous','next','toggle']){actions.action(method);assert.equal(op,method)}
actions.action('up');assert.equal(muted,false);assert.ok(Math.abs(volume-.58)<.001)
volume=0;actions.action('down');assert.equal(volume,0)
volume=.99;actions.action('up');assert.equal(volume,1)
commands.visibility();assert.equal(packets.at(-1)[0],'visibility')
settings.width=440;change();commands.defaults();assert.equal(packets.at(-1)[1].width,300)
off();const n=packets.length;tick();assert.equal(packets.length,n)
console.log('播放控制、时钟校准、跳转、命令与退出通过')

// 冷启动时服务晚于模组挂载，定时检查、事件回调和滚轮操作都不能使模组退出。
let ready=0,checkStartup,control,level=.5
const history=[],startupEvents={}
const cold=client({env:{context:'main'},
  playback:{
    getState(){
      if(ready<1)throw Error('playback-unavailable-in-main-context')
      if(ready===3)throw Error('unexpected')
      return {...state}
    },
    getVolume(){if(!ready)throw Error('playback-unavailable-in-main-context');return {volume:level,muted:false}},
    setVolume:v=>{level=v}
  },
  lyrics:{getLines(){if(ready<2)throw Error('lyrics-unavailable-in-main-context');return lines}},
  registries:{settingsSections:{register:()=>({settings:{get:()=>defaults,onChange:()=>{}}})},
    commands:{register:()=>{}},stageLayers:{register:()=>{}}},
  events:{on:(k,f)=>startupEvents[k]=f},
  every:(ms,fn)=>{if(ms===250)checkStartup=fn},
  rpc:{call:async(k,p)=>history.push([k,p]),on:(_,fn)=>control=fn}
})
assert.equal(typeof cold,'function')
control('up');checkStartup();checkStartup()
startupEvents['playback.songChanged']()
await new Promise(resolve=>setImmediate(resolve))
ready=1;checkStartup()
assert.deepEqual(history.map(p=>p[0]),['config'])
ready=2;checkStartup()
assert.equal(history.at(-1)[1].lines,lines)
assert.equal(level,.5)
control('up');assert.deepEqual(history.at(-1),['volume',{percent:53,muted:false}])
ready=0;checkStartup()
ready=2;checkStartup()
assert.equal(history.at(-1)[1].lines,lines)
ready=3;assert.throws(checkStartup,/unexpected/)
cold()
const after=history.length
checkStartup();control('down')
assert.equal(history.length,after)
console.log('冷启动、播放和歌词延迟就绪、恢复与音量回执通过')

// 菜单可能在下一轮操作以后才发出关闭通知。
{
  const screenA={topBar:false,rect:{height:48}},screenB={topBar:true,rect:{height:40}},popups=[],ops=[],warnings=[]
  const win={isDestroyed:()=>false}
  const Menu={
    buildFromTemplate(items){
      return {
        items,
        popup(options){this.options=options;popups.push(this)},
        closePopup(owner){assert.equal(owner,win);this.closed=true}
      }
    }
  }
  const popup=menu.createMenu(Menu,op=>ops.push(op),msg=>warnings.push(msg))
  const turn=()=>new Promise(resolve=>setImmediate(resolve))
  const open=(row,accepts=()=>true,x=0)=>popup.open(row,win,accepts,x)
  open(screenA);popup.close(screenA);await turn()
  open(screenA,()=>false);await turn()
  assert.equal(popups.length,0)
  open(screenA);await turn()
  const first=popups.at(-1)
  assert.deepEqual([first.options.x,first.options.y],[0,0])
  assert.deepEqual(first.items.map(x=>x.label),['打开 Folia','播放 / 暂停','上一首','下一首','临时隐藏歌词'])
  open(screenB,()=>true,84);await turn()
  const second=popups.at(-1)
  assert.deepEqual([second.options.x,second.options.y],[84,40])
  assert.ok(first.closed)
  first.options.callback()
  first.items[1].click()
  popup.close(screenA)
  assert.ok(!second.closed)
  assert.deepEqual(ops,[])
  popup.close()
  assert.ok(second.closed)
  for(let i=0;i<5;i++){
    open(screenA);await turn()
    const m=popups.at(-1)
    m.items[i].click()
    m.options.callback()
  }
  assert.deepEqual(ops,['show','toggle','previous','next','hide'])
  assert.deepEqual(warnings,[])
}
console.log('右键菜单、延迟关闭、跨屏切换和五项操作通过')
