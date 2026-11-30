const groups=[
  [.91,'快乐 开心 欢喜 幸福 欢呼 闪耀 绽放 美好 甜蜜 欣喜 自由 盛开 期待 照亮 happy joyful glad joy celebrate'],
  [.78,'相爱 爱你 爱着 拥抱 温暖 希望 勇敢 梦想 重逢 释怀 放下 阴霾散去 奔赴 坚定 炽热 love hope embrace together courage'],
  [.22,'孤独 寂寞 失落 想念 怀念 遗憾 眼泪 哭泣 离别 道别 失去 难过 悲伤 伤心 lonely sad tears goodbye regret grief'],
  [.09,'心碎 绝望 崩溃 恨你 怨恨 撕裂 痛苦 煎熬 恐惧 害怕 憎恨 broken hopeless hate fear despair'],
]
const values=new Map(groups.flatMap(([score,terms])=>terms.split(' ').map(term=>[term,score])))
const terms=[...values.keys()].sort((a,b)=>b.length-a.length)
const pattern=new RegExp(terms.map(w=>/^[a-z]+$/.test(w)?'\\b'+w+'\\b':w).join('|'),'gu')
const contrast=/但(?:是)?|可是|然而|不过|却|\b(?:but|however|yet)\b/gi
function lineScore(line) {
  let total=0, weight=0
  const parts=line.toLowerCase().split(contrast)
  parts.forEach((part,i)=>{
    for(const match of part.matchAll(pattern)) {
      const prefix=part.slice(0,match.index).split(/[，。！？；,.!?;]/).at(-1)
      const negated=/(?:并不|并非|不是|没有|从未|不会|不再|没|不)(?:再|曾|太|很|那么)?\s*$|\b(?:not|never|no|don't|didn't|can't)\s+(?:very\s+)?$/i.test(prefix)
      const strong=/(?:非常|特别|真的|太|最)\s*$|\b(?:very|really|so)\s+$/i.test(prefix)
      const distance=values.get(match[0])-.5
      const v=.5+distance*(negated?-.8:1)
      const w=(i>0?1.5:1)*(strong?1.2:1)
      total+=v*w; weight+=w
    }
  })
  return weight ? total/weight : null
}
export function analyzeLyrics(text,duration) {
  const offset=Number(text.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000
  let hasTiming=false
  const lines=[]
  for(const raw of text.split(/\r?\n/)) {
    const stamps=[...raw.matchAll(/\[(\d+):(\d{2})(?:[.:](\d{1,3}))?\]/g)]
    hasTiming ||= stamps.length>0
    const content=raw.replace(/\[[^\]]*\]/g,'').trim()
    if(!content||/^(?:词|曲|编曲|作词|作曲|制作|lyrics|music)\s*[:：]/i.test(content)) continue
    const score=lineScore(content)
    if(score===null) continue
    if(stamps.length) {
      for(const [,m,s,f] of stamps) {
        const time=Math.max(0,+m*60+ +s+Number('0.'+(f||0))+offset)
        if(time<duration) lines.push({time,score})
      }
    } else lines.push({time:null,score})
  }
  const usable=hasTiming?lines.filter(line=>line.time!==null):lines
  const mean=items=>items.length?items.reduce((sum,line)=>sum+line.score,0)/items.length:null
  return {global:mean(usable),hasTiming,scoredLines:usable.length,forSegment:(start,end,last=false)=>hasTiming
    ?mean(usable.filter(line=>line.time>=start&&(line.time<end||last&&line.time===end))):null}
}
