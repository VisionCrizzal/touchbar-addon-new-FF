/**
 * Opt-in data-only JSON bridge for Violentmonkey / Tampermonkey userscripts.
 * Injected dynamically ONLY on user-allowlisted domains when enabled in Settings.
 */

import {
  PROTOCOL_VERSION,
  validateUserscriptLayout,
  validateUserscriptUpdate,
} from './userscriptSchema'

;(() => {
  if (window.__touchbarUserscriptBridgeLoaded) return
  window.__touchbarUserscriptBridgeLoaded = true

  const PAGE_SOURCE = 'touchbar-userscript'
  const ADDON_SOURCE = 'touchbar-addon'

  const targetOrigin =
    window.location.origin && window.location.origin !== 'null'
      ? window.location.origin
      : null

  if (!targetOrigin) return

  function postToPage(payload) {
    try {
      window.postMessage(
        {
          source: ADDON_SOURCE,
          version: PROTOCOL_VERSION,
          ...payload,
        },
        targetOrigin
      )
    } catch {
      // Ignore cross-origin or torn-down window errors
    }
  }

  window.addEventListener('message', event => {
    if (event.source !== window) return
    if (event.origin !== targetOrigin) return

    const data = event.data
    if (
      !data ||
      typeof data !== 'object' ||
      data.source !== PAGE_SOURCE ||
      data.version !== PROTOCOL_VERSION
    ) {
      return
    }

    switch (data.type) {
      case 'ping':
        postToPage({ type: 'ready' })
        break

      case 'change_layout': {
        const result = validateUserscriptLayout(data.layout)
        if (!result.ok) {
          postToPage({ type: 'error', message: result.error })
          return
        }
        browser.runtime
          .sendMessage({
            scope: 'userscript_bridge',
            type: 'change_layout',
            layout: result.layout,
          })
          .catch(() => {})
        break
      }

      case 'update_item': {
        const result = validateUserscriptUpdate(data.name, data.values)
        if (!result.ok) {
          postToPage({ type: 'error', message: result.error })
          return
        }
        browser.runtime
          .sendMessage({
            scope: 'userscript_bridge',
            type: 'update_item',
            name: result.name,
            values: result.values,
          })
          .catch(() => {})
        break
      }

      case 'clear_layout':
        browser.runtime
          .sendMessage({
            scope: 'userscript_bridge',
            type: 'clear_layout',
          })
          .catch(() => {})
        break
    }
  })

  browser.runtime.onMessage.addListener(message => {
    if (!message || message.scope !== 'userscript_bridge_response') return
    if (message.type !== 'action') return

    postToPage({
      type: 'action',
      target: typeof message.target === 'string' ? message.target : 'button',
      name: typeof message.name === 'string' ? message.name : '',
      ...(typeof message.value === 'number' && Number.isFinite(message.value)
        ? { value: message.value }
        : {}),
    })
  })

  postToPage({ type: 'ready' })
})()
