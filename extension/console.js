// Runs in the page world at document_start. Only instrument a marked scan navigation.
// Never copy console arguments, exception text, DOM content or stacks into the report.
;(() => {
  if (!/^#faultline-[a-f0-9]{32}$/.test(location.hash)) return
  const key = location.hash.slice(1)
  history.replaceState(history.state, "", location.pathname + location.search)
  const stats = { errors: 0, warnings: 0, crashes: 0, line: 0 }
  Object.defineProperty(window, key, { value: stats, configurable: true })
  function crash(e) {
    stats.crashes++
    if (!stats.line) stats.line = e.lineno || 0
  }
  addEventListener("error", crash)
  addEventListener("unhandledrejection", crash)
  for (const [method, field] of [
    ["error", "errors"],
    ["warn", "warnings"],
  ]) {
    const original = console[method]
    console[method] = function (...args) {
      stats[field]++
      return Reflect.apply(original, console, args)
    }
  }
})()
