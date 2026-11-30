import {analyzeLyrics} from './lyrics.js?v=lyric-coverage'
import {createStage} from './stage.js?v=full-stage'
import {analyzeMood,aggregate} from './deam-mood.js?v=segment-emotion'
const get=id=>document.getElementById(id)
const audio=get('audio'), fileInput=get('file'), status=get('status'), seek=get('seek')
const labels={intro:'前奏',verse:'主歌',chorus:'副歌',bridge:'桥段',inst:'间奏',solo:'独奏',break:'间歇',outro:'尾奏',start:'开头',end:'结尾',silence:'静音',other:'其他'}
const split=0.50
const fadeSeconds=0.6
const paletteSelect=get('palette'), paletteRule=get('palette-rule')
let palettes=[]
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x))
const wrapHue=h=>((h%360)+360)%360
const hueDelta=(from,to)=>((to-from+540)%360)-180
const mix=(a,b,t)=>a+(b-a)*t

function warmInfluence({valence,arousal}) {
  const ease=t=>t*t*(3-2*t)
  return ease(clamp((arousal-.45)/.15,0,1))*ease(clamp((valence-.50)/.10,0,1))
}
function emotionHue({valence,arousal}) {
  const cool=mix(223,169,valence)
  const vivid=valence<=.5 ? mix(260,308,valence*2) : mix(308,393,(valence-.5)*2)
  const base=wrapHue(mix(cool,vivid,arousal))
  const warm=mix(48,30,clamp((valence-.60)/.40,0,1))
  return wrapHue(base+hueDelta(base,warm)*warmInfluence({valence,arousal}))
}
// Corners are negative/positive valence at low arousal, then at high arousal.
const scoreAnchors=[
  {h:218,s:54,l:50}, {h:155,s:52,l:50},
  {h:326,s:76,l:50}, {h:37,s:80,l:50},
]
function scoreColor({valence,arousal}) {
  const colors=scoreAnchors.map(rgb)
  const channels=colors[0].map((_,i)=>mix(
    mix(colors[0][i],colors[1][i],valence),
    mix(colors[2][i],colors[3][i],valence),arousal))
  const [r,g,b]=channels, max=Math.max(...channels), min=Math.min(...channels), delta=max-min
  const h=delta<1e-8?0:60*(max===r?(g-b)/delta:max===g?2+(b-r)/delta:4+(r-g)/delta)
  const [cool,soft,vivid,warm]=scoreAnchors.map(anchor=>anchor.s)
  const saturation=mix(mix(cool,soft,valence),mix(vivid,warm,valence),arousal)
  const contrast=Math.min(1,Math.hypot(2*valence-1,2*arousal-1))
  return {h:wrapHue(h),s:mix(48,saturation,contrast)}
}
function hueName(h) {
  if(h<20||h>=345) return '暖红'
  if(h<65) return '琥珀'
  if(h<155) return '叶绿'
  if(h<195) return '青绿'
  if(h<244) return '海蓝'
  if(h<286) return '雾紫'
  return '玫紫'
}
const moodColors={
  happy:{name:'愉悦',h:41,s:72},
  sad:{name:'悲伤',h:216,s:48},
  aggressive:{name:'激烈',h:355,s:78},
  relaxed:{name:'放松',h:171,s:48},
}
function classifyMood(scores) {
  const keys=Object.keys(moodColors)
  if(!keys.every(key=>Number.isFinite(scores[key]))) return null
  keys.sort((a,b)=>scores[b]-scores[a])
  const [first,second]=keys
  return {primary:moodColors[first],secondary:scores[first]-scores[second]<.10?moodColors[second]:null}
}
function moodLabel(scores,classification=classifyMood(scores)) {
  if(classification) return classification.primary.name+(classification.secondary?' / '+classification.secondary.name:'')
  return (scores.arousal>=.5?'高唤醒':'低唤醒')+' / '+(scores.valence>=.5?'偏正效价':'偏负效价')
}
function generatePalettes(song) {
  const anchor=paletteRule.value==='scores' ? scoreColor(song).h : emotionHue(song)
  const offset=8+7*song.arousal
  const saturation=46+16*song.arousal
  const lightness=49+12*song.valence
  return [
    {hueShift:0,saturation,lightness,label:'均衡'},
    {hueShift:-offset,saturation:saturation-11,lightness:lightness+5,label:'柔和'},
    {hueShift:offset,saturation:saturation+9,lightness:lightness-4,label:'浓郁'},
  ].map(p=>({...p,name:paletteRule.value==='category' ? p.label+' · 分段情绪' : p.label+' · '+hueName(wrapHue(anchor+p.hueShift)),anchor}))
}
function loadPalettes() {
  palettes=generatePalettes(whole)
  paletteSelect.replaceChildren(...palettes.map((p,i)=>new Option(p.name,String(i))))
  paletteSelect.disabled=false
}
let emotionModel='deam-msd-musicnn-1'
let rows=[], whole=null, duration=0, picked=-1, follow=true, mode=fadeSeconds, source='', url, samples, drumHits=[]
let render=()=>{}
try {render=createStage(get('stage'))} catch {get('stage').textContent='三维预览需要浏览器支持 WebGL'}
const clock=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')
const color=r=>`hsl(${r.h} ${r.s}% ${r.l}%)`
const rangeInputs=[...get('controls').querySelectorAll('input[data-key]')]
function look(scores, previousRow) {
  const {valence,arousal}=scores
  const classification=classifyMood(scores)
  const mood=moodLabel(scores,classification)
  const category=paletteRule.value==='category' ? classification : null
  const palette=palettes[Number(paletteSelect.value)]
  const scoreBased=paletteRule.value==='scores' ? scoreColor(scores) : null
  const natural=scoreBased?.h ?? emotionHue(scores)
  const harmonized=scoreBased ? natural : natural+hueDelta(natural,palette.anchor)*.24*(1-warmInfluence(scores))
  const categoryHue=category && category.primary.h+
    (category.secondary ? clamp(hueDelta(category.primary.h,category.secondary.h)*.12,-6,6) : 0)
  const lyricShift=Number.isFinite(scores.lyricValence) ? valence-scores.audioValence
    : lyricInfo?.hasTiming===false ? whole.valence-whole.audioValence : 0
  const tone=Number.isFinite(lyricShift) ? clamp(lyricShift*30,-7,7) : 0
  const h=wrapHue(category ? categoryHue+palette.hueShift*.55+tone : harmonized+palette.hueShift)
  let rounded=Math.round(h)%360
  const previous=previousRow?.predicted
  if(!category&&!scoreBased&&warmInfluence(scores)<.99&&previous&&Math.abs(hueDelta(previous.h,rounded))<8) {
    const direction=hueDelta(previous.h,h)<0 ? -1 : 1
    rounded=wrapHue(previous.h+direction*9)
  }
  const initialLightness=clamp(palette.lightness+14*(valence-whole.valence),42,72)
  const arousalChange=previousRow ? (arousal-previousRow.scores.arousal)*100 : 0
  const valenceChange=previousRow ? (valence-previousRow.scores.valence)*100 : 0
  const arousalThreshold=whole.valence<.5 ? 2.5 : 5
  const direction=Math.abs(arousalChange)>=arousalThreshold-1e-9 ? Math.sign(arousalChange)
    : Math.abs(valenceChange)>=10-1e-9 ? Math.sign(valenceChange) : 0
  const lightnessStep=direction>0 ? (arousal<.5 ? 10 : 20) : direction*20
  const minimumLightness=whole.arousal>=.5&&whole.valence>=.5 ? 50 : 0
  const lightness=clamp((previous?.l ?? initialLightness)+lightnessStep,minimumLightness,100)
  return {mood,predicted:{
    h:rounded,
    s:Math.round(clamp(category ? category.primary.s+palette.saturation-(46+16*whole.arousal) : scoreBased ? scoreBased.s*(palette.saturation/(46+16*whole.arousal)) : palette.saturation+22*(arousal-whole.arousal),scoreBased?35:25,83)),
    l:Math.round(lightness),
    intensity:100,
  }}
}
function pulse(delta, width) {
  return delta>=0 && delta<width ? Math.pow(1-delta/width,2) : 0
}
function lastHit(time) {
  let low=0, high=drumHits.length
  while(low<high) {
    const mid=(low+high)>>1
    if(drumHits[mid]<=time) low=mid+1
    else high=mid
  }
  return drumHits[low-1] ?? -Infinity
}
async function job(file) {
  const form=new FormData(); form.set('file',file)
  const load=async response=>{
    const result=await response.json()
    if(!response.ok) throw new Error(result.detail || '无法连接分段服务')
    return result
  }
  const {id}=await fetch('/api/structure/jobs',{method:'POST',body:form}).then(load)
  for(;;) {
    await new Promise(r=>setTimeout(r,1800))
    const result=await fetch('/api/structure/jobs/'+encodeURIComponent(id),{cache:'no-store'}).then(load)
    if(result.status==='complete') return result
    if(result.status==='failed') {
      const error=new Error(result.detail); error.code=result.code; throw error
    }
  }
}
async function waveRetry(file) {
  const audio=await new OfflineAudioContext(2,1,44100).decodeAudioData(await file.arrayBuffer())
  const channels=Math.min(2,audio.numberOfChannels), bytes=audio.length*channels*2
  if(bytes+44>100*1024**2) throw new Error('转换后的 WAV 超过 100 MiB，请导入 FLAC')
  const buffer=new ArrayBuffer(44+bytes), header=new DataView(buffer)
  for(const [position,tag] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])
    for(let i=0;i<tag.length;i++) header.setUint8(position+i,tag.charCodeAt(i))
  header.setUint32(4,36+bytes,true); header.setUint32(16,16,true)
  header.setUint16(20,1,true); header.setUint16(22,channels,true)
  header.setUint32(24,audio.sampleRate,true); header.setUint32(28,audio.sampleRate*channels*2,true)
  header.setUint16(32,channels*2,true); header.setUint16(34,16,true); header.setUint32(40,bytes,true)
  for(let channel=0;channel<channels;channel++) {
    const data=audio.getChannelData(channel)
    for(let i=0;i<data.length;i++) {
      const v=Math.max(-1,Math.min(1,data[i]))
      header.setInt16(44+2*(i*channels+channel),Math.round(v*(v<0?32768:32767)),true)
    }
  }
  return new File([buffer],file.name.replace(/\.mp3$/i,'.wav'),{type:'audio/wav'})
}
function drawWave() {
  const canvas=get('wave'), width=canvas.clientWidth, height=70
  canvas.width=width; canvas.height=height
  const ctx=canvas.getContext('2d')
  if(!samples || !width) return
  ctx.fillStyle='#8f9fb5'
  const stride=samples.length/width
  for(let x=0;x<width;x++) {
    let max=0
    for(let i=Math.floor(x*stride);i<Math.floor((x+1)*stride);i++) max=Math.max(max,Math.abs(samples[i]))
    const h=Math.max(1,max*height*.9)
    ctx.fillRect(x,(height-h)/2,1,h)
  }
  ctx.fillStyle='#f9b75c'
  for(const time of drumHits) ctx.fillRect(time/duration*width,0,2,9)
}
new ResizeObserver(drawWave).observe(get('wave'))
const segmentScores = ({arousal,valence}) =>
  '唤醒度 '+(arousal*100).toFixed(1)+' / 100 · 效价 '+(valence*100).toFixed(1)+' / 100'
const boundaryTime=get('boundary-time'), boundarySlider=get('boundary-slider')
function boundaryBounds(index) {
  const earlier=rows[index-1], later=rows[index]
  if(!earlier||!later) return null
  const min=Math.ceil((earlier.start+.02)*1000)/1000
  const max=Math.floor((later.end-.02)*1000)/1000
  return min<=max?{min,max}:null
}
function showBoundary(index) {
  const bounds=boundaryBounds(index)
  get('boundary-controls').hidden=!bounds
  if(!bounds) return
  for(const control of [boundaryTime,boundarySlider]) {
    control.min=bounds.min; control.max=bounds.max
    control.value=rows[index].start
  }
}
function moveBoundary(index, seconds) {
  const bounds=boundaryBounds(index)
  if(!bounds||!Number.isFinite(seconds)) return false
  const time=clamp(Math.round(seconds*1000)/1000,bounds.min,bounds.max)
  rows[index-1].end=time
  rows[index].start=time
  return true
}
function editBoundary(seconds) {
  if(!moveBoundary(picked,seconds)) {showBoundary(picked);return}
  if(audio.paused) follow=false
  update()
  get('export-result').textContent=''
}
boundarySlider.oninput=()=>editBoundary(boundarySlider.valueAsNumber)
boundaryTime.onchange=()=>editBoundary(boundaryTime.valueAsNumber)
function colorReferences({h,s,l}) {
  const hue=angle=>`hsl(${angle} 100% 50%)`
  const saturation=value=>`hsl(${h} ${value}% ${l}%)`
  const lightness=value=>`hsl(${h} ${s}% ${value}%)`
  return {
    h:`linear-gradient(90deg,${[0,60,120,180,240,300,360].map(hue).join(',')})`,
    s:`linear-gradient(90deg,${saturation(0)},${saturation(100)})`,
    l:`linear-gradient(90deg,${lightness(0)},${lightness(50)},${lightness(100)})`,
  }
}
function select(index, jump=false) {
  if(jump) {audio.currentTime=rows[index].start; follow=true}
  picked=index
  const row=rows[index]
  get('controls').disabled=!row
  get('reset').disabled=!row
  const references=colorReferences(row ?? {h:210,s:50,l:50})
  for(const input of rangeInputs) input.nextElementSibling.style.background=references[input.dataset.key]
  showBoundary(index)
  get('segment-scores').textContent=row ? segmentScores(row.scores) : ''
  if(row?.scores.lyricValence!=null) {
    get('segment-scores').textContent+=' · 音频效价 '+(row.scores.audioValence*100).toFixed(1)
      +' · 歌词效价 '+(row.scores.lyricValence*100).toFixed(1)
  }
  get('segment').textContent=row ? `${labels[row.label]||row.label} · ${row.mood}` : '选择一个段落'
  for(const el of document.querySelectorAll('[data-index]')) el.setAttribute('aria-current',String(+el.dataset.index===index))
  if(row) for(const input of rangeInputs) {
    input.value=row[input.dataset.key]
    input.previousElementSibling.value=input.value
  }
}
function segments() {
  for(const id of ['sections','list']) {
    get(id).replaceChildren(...rows.map((row,i)=>{
      const button=document.createElement('button')
      button.dataset.index=i
      button.title=`${clock(row.start)}–${clock(row.end)} · ${row.mood} · ${segmentScores(row.scores)}`
      button.onclick=()=>select(i,true)
      const name=labels[row.label]||row.label
      if(id==='sections') {
        button.style.left=100*row.start/duration+'%'
        button.style.width=100*(row.end-row.start)/duration+'%'
        button.style.background=color(row)
        button.textContent=name
      } else {
        const dot=document.createElement('i'); dot.style.background=color(row)
        button.append(dot,`${clock(row.start)} ${name} · ${row.mood} · ${segmentScores(row.scores)}`)
      }
      return button
    }))
  }
}
function update() {
  if(!rows[picked]) return
  segments(); select(picked)
}
for(const input of rangeInputs) input.oninput=()=>{
  if(!rows[picked]) return
  follow=false
  const row=rows[picked], key=input.dataset.key
  row.edits[key]=row[key]=+input.value
  update()
}
get('reset').onclick=()=>{if(rows[picked]) {rows[picked].edits={}; Object.assign(rows[picked],rows[picked].predicted); update()}}
paletteSelect.onchange=()=>{
  let previous
  for(const row of rows) {
    row.predicted=look(row.scores,previous).predicted
    Object.assign(row,row.predicted,row.edits)
    previous=row
  }
  update()
}
const lyricInput=get('lyrics'), lyricState=get('lyrics-state'), lyricClear=get('lyrics-clear')
let lyricInfo=null
const lyricWeight=.60
const fused=(audioValence,textValence)=>textValence===null ? audioValence : mix(audioValence,textValence,lyricWeight)
function lyricUI() {
  lyricState.hidden=!lyricInfo; lyricClear.hidden=!lyricInfo
  if(lyricInfo) {
    const scope=lyricInfo.hasTiming===false?'TXT · 全曲':'歌词效价'
    const lines=Number.isFinite(lyricInfo.scoredLines)?` · 命中 ${lyricInfo.scoredLines} 行`:''
    lyricState.textContent=`${scope} ${(lyricInfo.global*100).toFixed(1)} · 融合后全曲 ${(whole.valence*100).toFixed(1)}${lines}`
  }
}
function applyLyrics(analysis) {
  const variant=paletteSelect.value
  whole.audioValence=whole.audioValence??whole.valence
  whole.valence=fused(whole.audioValence,analysis?.global??null)
  rows.forEach((row,i)=>{
    const score=row.scores, text=analysis?.forSegment(row.start,row.end,i===rows.length-1)??null
    score.audioValence=score.audioValence??score.valence
    score.lyricValence=text
    score.valence=fused(score.audioValence,text)
    row.mood=moodLabel(score)
  })
  lyricInfo=analysis?{global:analysis.global,weight:lyricWeight,hasTiming:analysis.hasTiming,scoredLines:analysis.scoredLines}:null
  lyricUI()
  loadPalettes(); paletteSelect.value=variant
  paletteSelect.onchange()
  updateSummary()
}
lyricInput.onchange=async()=>{
  const file=lyricInput.files[0], target=whole
  lyricInput.value=''
  if(!file||!target||!rows.length) return
  try {
    if(file.size>1024*1024) throw new Error('歌词文件请控制在 1 MB 内')
    const bytes=await file.arrayBuffer()
    if(whole!==target) return
    const prefix=new Uint8Array(bytes,0,Math.min(bytes.byteLength,2))
    const encoding=prefix[0]===255&&prefix[1]===254?'utf-16le'
      :prefix[0]===254&&prefix[1]===255?'utf-16be':'utf-8'
    let text=new TextDecoder(encoding).decode(bytes)
    if(text.includes('�')) text=new TextDecoder('gb18030').decode(bytes)
    const analysis=analyzeLyrics(text,duration)
    if(analysis.global===null) throw new Error('未识别到可评分的歌词，当前配色保持原样')
    applyLyrics(analysis)
    status.textContent=analysis.hasTiming?'LRC 已按时间匹配段落，配色已更新':'TXT 已参与全曲效价，配色已更新'
  } catch(error) {status.textContent=error.message}
}
lyricClear.onclick=()=>{
  if(!whole) return
  applyLyrics(null)
  status.textContent='已切回仅音频效价'
}
paletteRule.onchange=()=>{
  if(!whole) return
  const variant=paletteSelect.value
  loadPalettes()
  paletteSelect.value=variant
  paletteSelect.onchange()
}
audio.onplay=()=>{follow=true}
seek.oninput=()=>{if(duration){follow=true; audio.currentTime=+seek.value*duration}}
function rgb({h,s,l}) {
  const saturation=s/100, light=l/100
  const a=saturation*Math.min(light,1-light)
  return [0,8,4].map(n=>{
    const k=(n+h/30)%12
    return light-a*Math.max(-1,Math.min(k-3,9-k,1))
  })
}
const neutral={h:225,s:30,l:50,intensity:100}
function tick() {
  requestAnimationFrame(tick)
  const t=audio.currentTime||0
  const active=rows.findLastIndex(row=>row.start<=t)
  if(follow && active!==picked && active>=0) select(active)
  const current=rows[follow?active:picked] || neutral
  const previous=follow && active>0 ? rows[active-1] : current
  const blend=mode && previous!==current ? Math.max(0,Math.min(1,(t-current.start)/mode)) : 1
  const a=rgb(previous), b=rgb(current), [r,g,blue]=a.map((v,i)=>v+(b[i]-v)*blend)
  const elapsed=t-current.start
  const playing=!audio.paused && !audio.seeking
  const cut=playing && follow && mode===0 && active>0
    ? Math.max(pulse(elapsed,.13),.68*pulse(elapsed-.19,.13)) : 0
  const heavyDrum=playing && follow ? .66*pulse(t-lastHit(t),.16) : 0
  const ledLevel=!whole || !playing || !follow ? 1 : mode===0
    ? 1+.62*heavyDrum+.55*cut
    : .79+.21*Math.cos(t*2*Math.PI/3)
  const drum=playing && follow && (mode!==0||active<=0||elapsed>=.4)
    ? heavyDrum : 0
  render({r,g,b:blue,intensity:previous.intensity+(current.intensity-previous.intensity)*blend,
    time:t, flash:Math.max(cut,drum), drumFlash:heavyDrum, ledLevel,
    arousal:whole?.arousal ?? .35})
  if(duration) {
    seek.value=Math.min(1,t/duration); get('head').style.left=100*seek.value+'%'
    get('time').textContent=clock(t)+' / '+clock(duration)
  }
}
select(-1)
tick()
const savedInput=get('saved')
let pendingDemo=null
function readDemo(data) {
  const number=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max
  const scores=value=>value&&['arousal','valence']
    .every(key=>number(value[key],0,1))
  const colors=row=>row&&number(row.h,0,360)&&number(row.s,0,100)&&number(row.l,0,100)
  if(typeof data?.source!=='string'||!number(data.duration,.01,1801)||!scores(data.wholeMood)
      ||!number(data.transitionSeconds,0,5)||!Array.isArray(data.sections)||!data.sections.length
      ||!data.sections.every((r,i)=>r&&number(r.start,0,data.duration)
        &&number(r.end,r.start,data.duration+.1)&&r.end>r.start
        &&(!i||r.start>=data.sections[i-1].end-.05)&&typeof r.label==='string'
        &&typeof r.mood==='string'&&scores(r.scores)&&colors(r)&&colors(r.predicted))) {
    throw new Error('请选择本工具导出的灯光时间表 JSON')
  }
  return data
}
savedInput.onchange=async()=>{
  const file=savedInput.files[0]
  savedInput.value=''
  if(!file||fileInput.disabled) return
  try {
    pendingDemo=readDemo(JSON.parse(await file.text()))
    status.textContent='请选择原音频 '+pendingDemo.source+'，将直接播放已保存方案'
  } catch(error) {
    pendingDemo=null; status.textContent=error.message
  }
}
function updateSummary() {
  get('summary').textContent=`全曲情绪 ${look(whole).mood} · 唤醒度 ${whole.arousal.toFixed(2)} · ${mode?mode+' 秒渐变':'直切'}`
}
function finishDemo(message) {
  segments(); select(0); updateSummary()
  status.textContent=message
  get('export').disabled=false
  lyricInput.disabled=false
}
const completeMoodButton=get('complete-mood')
completeMoodButton.onclick=async()=>{
  if(!samples||!rows.length) return
  const current=rows
  completeMoodButton.disabled=true
  status.textContent='正在补算段落情绪…'
  try {
    const points=await analyzeMood(samples,progress=>{
      if(rows===current) status.textContent='正在补算段落情绪 · '+progress+'%'
    })
    if(rows!==current) return
    const categories=Object.keys(moodColors)
    const scores=current.map(row=>{
      const result=aggregate(points,row.start,row.end)
      return Object.fromEntries(categories.map(key=>[key,result[key]]))
    })
    if(!scores.every(classifyMood)) throw new Error('没有得到完整的段落情绪分数')
    current.forEach((row,i)=>{
      Object.assign(row.scores,scores[i])
      row.mood=moodLabel(row.scores)
    })
    paletteRule.options[0].disabled=false
    paletteRule.value='category'
    paletteRule.onchange()
    updateSummary()
    completeMoodButton.hidden=true
    status.textContent='段落情绪已补齐，已启用按段落情绪配色'
  } catch(error) {
    if(rows===current) status.textContent='补算失败：'+error.message
  } finally {
    completeMoodButton.disabled=false
  }
}
function restoreDemo(demo) {
  if(Math.abs(duration-demo.duration)>.35) throw new Error('音频时长与时间表不符，请选择原音频')
  whole=demo.wholeMood; mode=demo.transitionSeconds
  lyricInfo=Number.isFinite(demo.lyricInfo?.global)?demo.lyricInfo:null
  lyricUI()
  emotionModel=demo.emotionModel || 'legacy-mood-formula'
  const canClassify=demo.sections.every(row=>classifyMood(row.scores))
  paletteRule.options[0].disabled=!canClassify
  completeMoodButton.hidden=canClassify
  paletteRule.value=demo.paletteRule==='category'&&canClassify?'category':['scores','research'].includes(demo.paletteRule)?'scores':'original' 
  loadPalettes()
  const index=palettes.findIndex(p=>p.name===demo.palette)
  if(index>=0) paletteSelect.value=String(index)
  rows=demo.sections.map(row=>({...row,end:Math.min(row.end,duration),intensity:100,
    predicted:{...row.predicted,intensity:100},edits:row.edits??{}})).filter(row=>row.end>row.start)
  drumHits=(Array.isArray(demo.drumHits)?demo.drumHits:[])
    .filter(t=>Number.isFinite(t)&&t>=0&&t<duration).sort((a,b)=>a-b)
  drawWave()
  finishDemo('已载入保存的灯光演示，点击播放即可')
}
fileInput.onchange=async()=>{
  const file=fileInput.files[0]
  if(!file) return
  let demo=pendingDemo
  if(demo&&file.name!==demo.source) {
    const startNew=confirm('音频与保存的演示不匹配。要放弃载入演示，分析新歌曲吗？')
    if(!startNew){fileInput.value=''; return}
    pendingDemo=null; demo=null
  }
  fileInput.disabled=true
  savedInput.disabled=true
  paletteRule.disabled=true
  audio.pause(); if(url) URL.revokeObjectURL(url)
  url=URL.createObjectURL(file); audio.src=url; source=file.name
  paletteSelect.disabled=true
  paletteSelect.replaceChildren(new Option('分析后生成三套配色',''))
  completeMoodButton.hidden=true
  lyricInput.disabled=true; lyricInfo=null; lyricUI()
  rows=[]; drumHits=[]; whole=null; samples=null; duration=0; follow=true
  segments(); select(-1); drawWave(); get('export').disabled=true; seek.disabled=true
  get('export-result').textContent=''
  get('summary').textContent=file.name; status.textContent='正在读取音频…'
  try {
    if(!/\.(mp3|wav|flac)$/i.test(source) && !(portfolio && /\.ogg$/i.test(source))) throw new Error('请选择 MP3、WAV 或 FLAC')
    const decoded=await new OfflineAudioContext(1,1,16000).decodeAudioData(await file.arrayBuffer())
    duration=decoded.duration; samples=decoded.getChannelData(0); drawWave(); seek.disabled=false
    if(demo) {
      restoreDemo(demo)
      pendingDemo=null
      return
    }
    if(portfolio) throw new Error('在线演示请载入时间表和对应音频，或点击「载入示例」。新歌分析请使用 Windows 离线版。')
    status.textContent='正在分离音轨和识别音乐结构…'
    let structure
    try {structure=await job(file)} catch(error) {
      if(error.code!=='audio_decode_failed'||!/\.mp3$/i.test(source)) throw error
      status.textContent='正在转码 MP3 并重新分析…'
      structure=await job(await waveRetry(file))
    }
    status.textContent='正在识别情绪…'
    const points=await analyzeMood(samples,p=>{status.textContent='正在识别情绪 · '+p+'%'})
    paletteRule.options[0].disabled=false
    emotionModel='deam-msd-musicnn-1'
    whole=aggregate(points,0,duration)
    loadPalettes()
    mode=whole.arousal>=split ? 0 : fadeSeconds
    drumHits=(structure.drum_hits||[]).filter(t=>t>=0&&t<duration)
    drawWave()
    rows=[]
    structure.sections.map(row=>({...row,end:Math.min(row.end,duration)})).filter(row=>row.end>row.start).forEach(row=>{
      const scores=aggregate(points,row.start,row.end), {mood,predicted}=look(scores,rows.at(-1))
      rows.push({...row,scores,mood,predicted,edits:{},...predicted})
    })
    if(!rows.length) throw new Error('模型未返回可用的音乐段落')
    finishDemo(rows.length+' 个音乐段落 · '+drumHits.length+' 个重鼓点')
  } catch(error) {status.textContent=error.message}
  finally {fileInput.disabled=false; savedInput.disabled=false; paletteRule.disabled=false; fileInput.value=''}
}
get('export').onclick=async()=>{
  const button=get('export'), resultLine=get('export-result')
  button.disabled=true
  resultLine.textContent='正在保存…'
  try {
    const palette=palettes[Number(paletteSelect.value)]?.name ?? ''
    const payload={source,duration,wholeMood:whole,emotionModel,lyricInfo,palette,paletteRule:paletteRule.value,arousalThreshold:split,transitionSeconds:mode,drumHits,cutFlashOffsetsSeconds:mode===0?[0,.19]:[],sections:rows}
    const json=JSON.stringify(payload,null,2)
    const response=portfolio ? null : await fetch('/api/lighting/export',{
      method:'POST',headers:{'Content-Type':'application/json'},body:json,
    })
    const result=portfolio ? {file:'lightcolor-timeline.json'} : await response.json().catch(()=>null)
    if((response && !response.ok) || typeof result?.file!=='string') {
      throw new Error(typeof result?.detail==='string' ? result.detail : '保存灯光时间表失败')
    }
    const download=document.createElement('a')
    const url=URL.createObjectURL(new Blob([json],{type:'application/json'}))
    download.href=url
    download.download=result.file.split('/').at(-1)
    document.body.append(download)
    download.click()
    download.remove()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
    resultLine.textContent='已保存并发起下载：'+download.download
    status.textContent=portfolio ? '灯光时间表已下载' : '项目副本：'+result.file
  } catch(error) {resultLine.textContent=error.message}
  finally {button.disabled=!rows.length}
}
const portfolio = !new URL(import.meta.url).pathname.startsWith('/static/') && await fetch(new URL('portfolio.json',import.meta.url))
  .then(response=>response.ok ? response.json() : null).then(config=>config?.demo===true,()=>false)
const demoButton=get('portfolio-demo')
if(portfolio && demoButton) {
  demoButton.hidden=false
  get('portfolio-note').hidden=false
  get('summary').textContent='载入示例，或打开已保存的演示'
  demoButton.onclick=async()=>{
    demoButton.disabled=true
    status.textContent='正在加载示例…'
    try {
      const read=async name=>{
        const result=await fetch(new URL('demo/'+name,import.meta.url))
        if(!result.ok) throw new Error('示例文件加载失败')
        return result
      }
      const [recording, structure]=await Promise.all([
        fetch('https://librosa.org/data/audio/Karissa_Hobbs_-_Lets_Go_Fishin.hq.ogg').then(response=>{if(!response.ok) throw new Error('示例音频加载失败'); return response.blob()}),
        read('analysis.json').then(response=>response.json()),
      ])
      const file=new File([recording],'lets-go-fishin.ogg',{type:'audio/ogg'})
      const decoded=await new OfflineAudioContext(1,1,16000).decodeAudioData(await file.arrayBuffer())
      duration=decoded.duration
      whole=aggregate(structure.points,0,duration)
      paletteRule.value='category'
      loadPalettes()
      const sections=[]
      for(const item of structure.sections) {
        const row={...item,end:Math.min(item.end,duration)}
        if(row.end<=row.start) continue
        const scores=aggregate(structure.points,row.start,row.end)
        const {mood,predicted}=look(scores,sections.at(-1))
        sections.push({...row,scores,mood,predicted,edits:{},...predicted})
      }
      pendingDemo=readDemo({source:file.name,duration,wholeMood:whole,
        transitionSeconds:whole.arousal>=split?0:fadeSeconds,emotionModel:'deam-msd-musicnn-1',
        paletteRule:'category',palette:palettes[0].name,sections,drumHits:structure.drum_hits||[]})
      const files=new DataTransfer()
      files.items.add(file)
      fileInput.files=files.files
      await fileInput.onchange()
    } catch(error) {
      status.textContent=error.message
    } finally {demoButton.disabled=false}
  }
}

