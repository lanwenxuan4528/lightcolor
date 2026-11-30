const categories=['happy','sad','aggressive','relaxed']
const positiveClass=[0,1,0,1]
const PATCH = 187
const BANDS = 96
const HOP = 256
const RATE = 16000
const STEP = 3
const clamp = value => Math.max(0, Math.min(1, value))

async function loadModels(assets) {
  return Promise.all(assets.models.map(({graph,weights},index)=>{
    if(index===0) {
      // The TF.js optimizer fused BiasAdd and ReLU. DEAM expects the pre-ReLU embedding.
      const embedding=graph.modelTopology.node.find(node=>node.name==='model/dense/Relu')
      if(!embedding || embedding.op!=='_FusedMatMul' ||
         embedding.attr.fused_ops.list.s.join(',')!=='Qmlhc0FkZA==,UmVsdQ==') {
        throw new Error('Unexpected MusiCNN embedding graph')
      }
      embedding.attr.fused_ops.list.s.pop()
    }
    return tf.loadGraphModel(tf.io.fromMemory({
      modelTopology:graph.modelTopology,
      weightSpecs:graph.weightsManifest.flatMap(group=>group.weights),
      weightData:Uint8Array.from(atob(weights),char=>char.charCodeAt(0)).buffer,
    }))
  }))
}
let engine
async function initialize(assets) {
  tf.wasm.setWasmPaths(assets.wasm)
  if (!await tf.setBackend('wasm')) throw new Error('TensorFlow WASM unavailable')
  await tf.ready()
  const wasmModule = await (Module.ready ?? Module)
  const extractor = new EssentiaModel.EssentiaTFInputExtractor(wasmModule, 'musicnn', false)
  return {extractor, models: await loadModels(assets)}
}

async function predict(samples, {extractor, models}) {
  const padded = new Float32Array(samples.length + PATCH * HOP)
  padded.set(samples, Math.floor(PATCH / 2) * HOP)
  const {melSpectrum} = extractor.computeFrameWise(padded, HOP)
  const points = []
  const total = Math.ceil(samples.length / RATE / STEP) + 1
  for (let first = 0; first < total; first += 6) {
    const count = Math.min(6, total - first)
    const features = new Float32Array(count * PATCH * BANDS)
    for (let i = 0; i < count; i++) {
      const center = Math.min((first + i) * STEP * RATE, samples.length - 1)
      const frame = Math.round(center / HOP)
      for (let j = 0; j < PATCH; j++) {
        const bands = melSpectrum[frame + j]
        if (bands) features.set(bands, (i * PATCH + j) * BANDS)
      }
    }
    const {scores,classes} = tf.tidy(() => {
      const input = tf.tensor3d(features,[count,PATCH,BANDS])
      const embedding=models[0].execute({'model/Placeholder':input},'model/dense/Relu')
      const output=models[1].predict(embedding.reshape([count,1,200]))
      if(output.size!==count*2) throw new Error('DEAM output must have two scores per window')
      const classes=models.slice(2).map((model,index)=>{
        const tensor=model.predict(input)
        if(tensor.size!==count*2) throw new Error('Unexpected mood output for '+categories[index])
        const values=tensor.dataSync()
        return Array.from({length:count},(_,i)=>values[i*2+positiveClass[index]])
      })
      return {scores:output.dataSync(),classes}
    })
    for(let i=0;i<count;i++) {
      const valence=scores[i*2],arousal=scores[i*2+1]
      if(!Number.isFinite(valence)||!Number.isFinite(arousal)) throw new Error('Invalid DEAM prediction')
      const moodScores=classes.map(values=>values[i])
      if(!moodScores.every(Number.isFinite)) throw new Error('Invalid mood classification')
      points.push({time:(first+i)*STEP,valence:clamp((valence-1)/8),arousal:clamp((arousal-1)/8),
        ...Object.fromEntries(categories.map((name,j)=>[name,clamp(moodScores[j])]))})

    }
    postMessage({progress: Math.round(100 * points.length / total), preview: points.slice(first)})
  }
  return points
}

self.onmessage = async ({data: {samples, assets}}) => {
  try {
    engine ??= initialize(assets)
    postMessage({points: await predict(samples, await engine)})
  } catch (error) {
    postMessage({error: String(error)})
  }
}
