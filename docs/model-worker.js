const MODEL_NAMES = ['happy', 'sad', 'aggressive', 'relaxed']
const POSITIVE_CLASS = [0, 1, 0, 1]
const PATCH = 187
const BANDS = 96
const HOP = 256
const RATE = 16000
const STEP = 3
const clamp = value => Math.max(0, Math.min(1, value))

const loadModels = assets => Promise.all(assets.models.map(({graph, weights}) =>
  tf.loadGraphModel(tf.io.fromMemory({
    modelTopology: graph.modelTopology,
    weightSpecs: graph.weightsManifest.flatMap(group => group.weights),
    weightData: Uint8Array.from(atob(weights), char => char.charCodeAt(0)).buffer,
  }))))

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
    const byModel = tf.tidy(() => {
      const input = tf.tensor3d(features, [count, PATCH, BANDS])
      return models.map((model, m) => {
        const output = model.predict(input)
        const values = output.dataSync()
        if (values.length !== count * 2) throw new Error('Unexpected output for ' + MODEL_NAMES[m])
        return Array.from({length: count}, (_, i) => values[i * 2 + POSITIVE_CLASS[m]])
      })
    })
    for (let i = 0; i < count; i++) {
      const [happy, sad, aggressive, relaxed] = byModel.map(values => values[i])
      if (![happy, sad, aggressive, relaxed].every(Number.isFinite)) throw new Error('Invalid model output')
      points.push({
        time: (first + i) * STEP,
        happy, sad, aggressive, relaxed,
        valence: clamp(0.5 + 0.47 * (happy - sad) + 0.17 * (relaxed - aggressive)),
        arousal: clamp(0.5 + 0.48 * (aggressive - relaxed) + 0.2 * (happy - sad)),
      })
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
