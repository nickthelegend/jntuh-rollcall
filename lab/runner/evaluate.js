// Only invoked in a disposable browser worker. The QuickJS guest gets no
// browser bindings. Every case uses a fresh memory- and time-bounded runtime.
export function evaluate(engine, code, tests) {
  return tests.map(({input}) => {
    const vm = engine.newContext()
    try {
      const stopAt = Date.now() + 200
      vm.runtime.setMemoryLimit(8 * 1024 * 1024)
      vm.runtime.setMaxStackSize(256 * 1024)
      vm.runtime.setInterruptHandler(() => Date.now() > stopAt)
      const source = code + '\n;String(solve(' + JSON.stringify(input) + '))'
      const result = vm.evalCode(source, 'solution.js', {type:'global'})
      if (result.error) {
        return result.error.consume(handle => {
          const err = vm.dump(handle)
          return { error: (err?.message || String(err)).slice(0, 500) }
        })
      }
      return result.value.consume(handle => ({actual: vm.getString(handle).slice(0, 2048)}))
    } finally { vm.dispose() }
  })
}
