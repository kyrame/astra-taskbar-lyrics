'use strict'
const text=s=>typeof s==='string'?s.replace(/[\r\n\t]/g,' ').slice(0,2048):''
const bound=(x,a,b)=>Math.min(b,Math.max(a,x))
// 时间单位统一为秒，字符位置按 DOM 的 UTF-16 索引计算。
function prepare(raw){
  const list=[]
  for(const item of raw||[]){
    const full=text(item?.fullText)
    if(!full.trim()||!Number.isFinite(item.startTime))continue
    const alt=role=>text(item[role]||item.alternateTexts?.find(x=>x.role===role)?.text)
    const parts=[]
    let cursor=0
    for(const word of item.words||[]){
      const units=word.syllables?.length?word.syllables:[word]
      for(const u of units){
        const frag=text(u.text).trim(),i=full.indexOf(frag,cursor)
        if(i<0||!frag||!Number.isFinite(u.startTime)||!(u.endTime>u.startTime))continue
        cursor=i+frag.length
        parts.push({from:i,to:cursor,a:u.startTime,b:u.endTime})
      }
    }
    list.push({text:full,tr:alt('translation'),rom:alt('romanization'),start:item.startTime,
      end:item.endTime,until:item.renderHints?.renderEndTime,parts})
  }
  list.sort((a,b)=>a.start-b.start)
  for(let i=0;i<list.length;i++){
    const l=list[i],next=list[i+1]?.start??Infinity
    if(!(l.end>l.start))l.end=Math.min(next,l.start+6)
    // 演唱结束后停在已唱完的状态，直到下一句开始。只有末句才退回歌曲信息。
    l.until=Number.isFinite(next)?next:Math.max(l.end,l.until||0)+0.7
    if(l.parts.length===1&&l.parts[0].to-l.parts[0].from===l.text.trim().length&&l.text.length>2)l.parts=[]
  }
  return list
}
function active(list,t){
  let a=0,b=list.length
  while(a<b){const i=(a+b)>>>1;if(list[i].start<=t)a=i+1;else b=i}
  return a&&t<list[a-1].until?a-1:-1
}
const keyOf=s=>s?JSON.stringify([s.source,s.id,s.title,s.artist,s.album]):''
module.exports={text,bound,prepare,active,keyOf}
