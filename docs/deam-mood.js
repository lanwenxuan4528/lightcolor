const categories=['happy','sad','aggressive','relaxed']
const modelFolders=['msd-musicnn-1-tfjs','deam-musicnn-msd-1-tfjs',
  ...categories.map(name=>'mood_'+name+'-musicnn-msd-2')]
const wasmNames = ['wasm','wasm-simd','wasm-threaded-simd'].map(name => 'tfjs-backend-' + name + '.wasm')
const scripts = ['tf.min.3.5.0.js','tf-backend-wasm-3.5.0.js','essentia.js-model.umd.js','essentia-wasm.module.js']
async function get(path) {
  const response = await fetch(new URL(path, import.meta.url))
  if (!response.ok) throw new Error('资源加载失败：' + path)
  return response
}
const base64 = blob => new Promise((resolve,reject) => {
  const reader = new FileReader()
  reader.onload=()=>resolve(reader.result.split(',')[1])
  reader.onerror=()=>reject(reader.error)
  reader.readAsDataURL(blob)
})
export async function analyzeMood(samples, progress) {
  const [runtime, workerSource, models] = await Promise.all([
    Promise.all(scripts.map(async name => (await get('assets/src/lib/' + name)).text())),
    get('deam-worker.js?v=segment-emotion').then(r=>r.text()),
    Promise.all(modelFolders.map(async name => {
      const root='assets/models/'+name+'/'
      const graph=await get(root+'model.json').then(r=>r.json())
      const paths=graph.weightsManifest.flatMap(group=>group.paths)
      const shards=await Promise.all(paths.map(path=>get(root+path).then(r=>r.blob())))
      return {graph,weights:await base64(new Blob(shards))}

    })),
  ])
  const wasm = Object.fromEntries(wasmNames.map(name => [name, new URL('assets/src/'+name, import.meta.url).href]))
  const url = URL.createObjectURL(new Blob([...runtime.flatMap(script=>[script,'\n;\n']),workerSource],{type:'text/javascript'}))
  const worker=new Worker(url)
  try {
    return await new Promise((resolve,reject) => {
      worker.onerror=e=>reject(new Error(e.message || '情绪模型运行失败'))
      worker.onmessage=({data})=>{
        if(data.error) reject(new Error(data.error))
        else if(data.points) resolve(data.points)
        else progress(data.progress)
      }
      worker.postMessage({samples,assets:{wasm,models}})
    })
  } finally {worker.terminate(); URL.revokeObjectURL(url)}
}
export function aggregate(points, start, end) {
  const keys=['arousal','valence',...categories]
  const result=Object.fromEntries(keys.map(k=>[k,0]))
  let total=0
  points.forEach((p,i)=>{
    const left=i ? (points[i-1].time+p.time)/2 : 0
    const right=i+1<points.length ? (p.time+points[i+1].time)/2 : Infinity
    const weight=Math.max(0,Math.min(right,end)-Math.max(left,start))
    if(!weight) return
    total+=weight
    for(const k of keys) result[k]+=p[k]*weight
  })
  if(!total) throw new Error('音乐段落没有可用的情绪预测')
  for(const k of keys) result[k]/=total
  return result
}
