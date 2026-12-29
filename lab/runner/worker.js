import { newQuickJSWASMModule, newVariant, RELEASE_SYNC } from 'quickjs-emscripten'
import wasmLocation from '@jitl/quickjs-wasmfile-release-sync/wasm?url'
import { evaluate } from './evaluate.js'

self.onmessage = async ({data:{ code, tests }}) => {
  try {
    const engine = await newQuickJSWASMModule(newVariant(RELEASE_SYNC, {wasmLocation}))
    self.postMessage({outputs: evaluate(engine, code, tests)})
  } catch {
    self.postMessage({error: 'Could not initialise the practice runner. Reload this tab and try again.'})
  }
}
