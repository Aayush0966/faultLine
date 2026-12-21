// Firefox webRequest cannot set a response status. Only wrap this document's fetch for HTTP tests.
;(() => {
  const page = window.wrappedJSObject
  const original = page.fetch
  let session, wrapper, timer

  function restore() {
    if (wrapper && page.fetch === wrapper) page.fetch = original
    session = null
    clearTimeout(timer)
    browser.runtime.onMessage.removeListener(receive)
    window.removeEventListener("pagehide", restore)
  }

  function intercept(input, init) {
    if (session && Date.now() < session.end) {
      const options = init?.wrappedJSObject ?? init
      const method = options?.method ?? input?.method ?? "GET"
      if (typeof method === "string" && method.toUpperCase() === "GET") {
        const url = new URL(input instanceof Request ? input.url : String(input), document.baseURI)
        if (url.origin === session.origin && url.pathname.startsWith(session.path)) {
          if ((options?.signal ?? input?.signal)?.aborted) return Reflect.apply(original, page, arguments)
          const status = session.status
          const body = JSON.stringify({ error: "Faultline test", status })
          const responseInit = cloneInto(
            { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
            window,
          )
          const response = new page.Response(body, responseInit)
          browser.runtime
            .sendMessage({ action: "httpResult", end: session.end, path: url.pathname.slice(0, 512) })
            .catch(() => {})
          return page.Promise.resolve(response)
        }
      }
    }
    return Reflect.apply(original, page, arguments)
  }

  function receive(message) {
    if (message.action === "restore" && message.end === session?.end) {
      restore()
      return Promise.resolve(true)
    }
    if (message.action !== "configure" || session || message.session.origin !== location.origin) return
    session = message.session
    // Compare and restore using the page's view of the function, across Firefox's Xray boundary.
    exportFunction(intercept, page, { defineAs: "fetch" })
    wrapper = page.fetch
    timer = setTimeout(restore, session.end - Date.now())
    return Promise.resolve(typeof wrapper === "function" && wrapper !== original)
  }
  browser.runtime.onMessage.addListener(receive)
  window.addEventListener("pagehide", restore)
})()
