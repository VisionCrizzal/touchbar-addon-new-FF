// ==UserScript==
// @name         Touch Bar: Custom Site Template
// @namespace    https://github.com/VisionCrizzal/touchbar-addon-new-FF
// @version      0.2.7
// @description  Minimal Violentmonkey starter template for the Opt-in Userscript JSON Bridge (data-only postMessage v1).
// @match        https://example.com/*
// @inject-into  content
// @grant        none
// @run-at       document-idle
// ==/UserScript==

;(function () {
  'use strict'

  // Prerequisites:
  // 1. Open Touchbar Addon popup -> Settings -> enable "Userscript JSON Bridge (Violentmonkey)".
  // 2. Add this site's hostname (e.g. example.com) to Allowed domains.

  const SOURCE_OUT = 'touchbar-userscript'
  const SOURCE_IN = 'touchbar-addon'
  const VERSION = 1

  function send(payload) {
    window.postMessage(
      { source: SOURCE_OUT, version: VERSION, ...payload },
      window.location.origin
    )
  }

  function pushLayout() {
    send({
      type: 'change_layout',
      layout: [
        { type: 'button', name: 'go-home', label: '', symbol: 'house', width: 36 },
        { type: 'button', name: 'scroll-top', label: 'Top' },
        { type: 'button', name: 'scroll-bottom', label: 'Bottom' },
      ],
    })
  }

  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const msg = event.data
    if (!msg || msg.source !== SOURCE_IN || msg.version !== VERSION) return

    if (msg.type === 'ready') {
      pushLayout()
      return
    }

    if (msg.type === 'error') {
      console.warn('[Touch Bar Bridge]', msg.message)
      return
    }

    if (msg.type === 'action') {
      switch (msg.name) {
        case 'go-home':
          window.location.href = '/'
          break
        case 'scroll-top':
          window.scrollTo({ top: 0, behavior: 'smooth' })
          break
        case 'scroll-bottom':
          window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
          break
      }
    }
  })

  send({ type: 'ping' })
})()
