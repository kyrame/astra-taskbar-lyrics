import {strict as assert} from 'node:assert'
import {EventEmitter} from 'node:events'
import {PassThrough,Writable} from 'node:stream'
import {createRequire} from 'node:module'
import client,{schema,keyOf} from './astra-taskbar-lyrics/client.mjs'
import timing from './astra-taskbar-lyrics/timing.cjs'
const require=createRequire(import.meta.url)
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
console.log('时间轴、音节、翻译、间奏、设置默认值通过')
const direct=process.argv.includes('--live')
let final,proc,received=[],rpc={},listeners={},actions={},next,stage,options,change,renderTick,hidden,volume=.5,toggles=0
const child=require('node:child_process'),spawn=child.spawn
child.spawn=(exe,args,opts)=>{
  if(direct){
    proc=spawn(exe,['--diagnostic'],opts)
    proc.stdout.on('data',d=>received.push(d.toString()))
    return proc
  }
  proc=new EventEmitter()
  proc.stdout=new PassThrough()
  proc.stdin=new Writable({write(b,_,done){received.push(JSON.parse(String(b)));done()}})
  return proc
}
const main=require('./astra-taskbar-lyrics/main.cjs')
child.spawn=spawn
let state={song,lines,state:'playing',position:2.5}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const sleep=n=>new Promise(resolve=>setTimeout(resolve,n))
let snap=0
main({log:{warn:e=>{throw Error(e)}},rpc:{handle:(k,h)=>rpc[k]=h,send:(k,d)=>actions[k](d)},
  onDispose:cb=>final=cb,runtime:{getPlaybackSnapshot:()=>{snap++;return state}}})
options={...defaults,subtitle:'translation',hideFull:false}
const off=client({env:{context:'main'},
  playback:{getState:()=>state,getVolume:()=>({volume}),setVolume:v=>volume=v,toggle:()=>toggles++},
  events:{on:(e,f)=>listeners[e]=f},lyrics:{getLines:()=>state.lines.length?state.lines:[]},
  registries:{settingsSections:{register:()=>({settings:{get:()=>options,onChange:f=>change=f,reset:()=>{options=defaults;change()}}})},
    stageLayers:{register:s=>stage=s},commands:{register:c=>{if(c.id==='visibility')hidden=c.run}}},
  every:(ms,fn)=>{if(ms===250)renderTick=fn},
  rpc:{call:async(k,p)=>rpc[k](p),on:(k,f)=>actions[k]=f}})
try{
  assert.ok(proc)
  if(direct){
    await sleep(1800)
    assert.match(received.join(''),/ready/)
    assert.match(received.join(''),/bounds /)
    state.position=6;listeners['playback.seeked']({position:6});await sleep(450)
    state.state='paused';listeners['playback.stateChanged']();await sleep(250)
    state={...state,song:{...song,id:'2',title:'后台切歌'},lines:[],state:'playing'}
    await sleep(2100)
    assert.ok(snap>0)
    assert.doesNotMatch(received.join(''),/error/)
    console.log('显示进程、主进程快照回退、定位通过',received.join('').trim())
    if(process.argv.includes('--idle')){
      hidden()
      await sleep(16000)
      assert.equal(proc.exitCode,0)
      hidden()
      await sleep(950)
      assert.equal(proc.exitCode,null)
      console.log('空闲退出与重新显示通过')
    }
  }else{
    assert.equal(received.at(-1).line.text,'你好 世界')
    let notify
    const unmount=stage.mount(null,{seed:1,song,lyricTime:{get:()=>2.85},getCoverUrl:()=>null,
      onChange:()=>{},onLyricTime:f=>notify=f,isPaused:()=>false})
    notify()
    listeners['playback.seeked']({position:5.1});await tick()
    assert.equal(received.at(-1).line.text,'再见')
    assert.ok(Math.abs(received.at(-1).time-5.45)<.1)
    unmount()
    state.state='paused';listeners['playback.stateChanged']();await tick()
    assert.equal(received.at(-1).playing,false)
    options.hidePaused=true;change();assert.equal(received.at(-1).kind,'hide')
    options.hidePaused=false;change()
    state={...state,song:{...song,id:'2'},lines:[]}
    listeners['playback.songChanged']();await tick()
    assert.equal(received.at(-1).line,null)
    const n=received.length
    renderTick();renderTick()
    assert.equal(received.length,n)
    rpc.art({key:keyOf(song),png:'iVBORw0KGgo'})
    assert.equal(received.length,n)
    rpc.art({key:keyOf(state.song),png:'iVBORw0KGgo'})
    assert.equal(received.at(-1).kind,'art')
    proc.stdout.write('toggle\nup\n');await tick()
    assert.equal(volume,.53);assert.equal(toggles,1)
    hidden();assert.equal(received.at(-1).kind,'hide')
    hidden();assert.equal(received.at(-1).kind,'line')
    console.log('双入口、跳转、偏移、暂停、封面防串歌、空歌词、快捷命令、音量通过')
  }
}finally{off();final()}
if(direct){
  const code=await new Promise(r=>proc.once('exit',r))
  assert.equal(code,0)
  console.log('辅助程序已正常退出')
}else assert.equal(received.at(-1).kind,'quit')
