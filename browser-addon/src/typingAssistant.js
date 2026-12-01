(() => {
  if (window.__touchbarTypingAssistantLoaded) return
  window.__touchbarTypingAssistantLoaded = true

  const ALLOWED_INPUT_TYPES = new Set([
    '',
    'text',
    'search',
    'email',
    'url',
    'tel',
  ])
  const SENSITIVE_AUTOCOMPLETE_RE = /password|one-time-code|cc-/i
  const SENSITIVE_ATTR_RE = /\b(pass(word|code)?|otp|pin|cvv|cvc|card.?num)/i
  const WORD_TAIL_RE = /([\p{L}\p{M}\p{N}'’-]+)$/u
  const NAV_KEYS = new Set([
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
    'Home',
    'End',
    'Backspace',
    'Delete',
    ' ',
    'Enter',
  ])

  let activeEditable = null
  let isComposing = false
  let contextTimer = null
  let blurTimer = null
  let postActionTimer = null
  let lastSentKey = ''

  function getDeepActiveElement() {
    let active = document.activeElement
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement
    }
    return active
  }

  function isSensitiveInput(el) {
    if (!el || !(el instanceof Element)) return true

    if (el.tagName === 'INPUT') {
      const type = String(el.getAttribute('type') || el.type || '').toLowerCase()
      if (!ALLOWED_INPUT_TYPES.has(type)) {
        return true
      }
    }

    if (
      el.readOnly ||
      el.disabled ||
      el.getAttribute('aria-readonly') === 'true' ||
      el.getAttribute('aria-disabled') === 'true'
    ) {
      return true
    }

    const autocomplete = el.getAttribute('autocomplete') || ''
    if (SENSITIVE_AUTOCOMPLETE_RE.test(autocomplete)) {
      return true
    }

    const identitySignals = [
      el.getAttribute('name') || '',
      el.id || '',
      el.getAttribute('aria-label') || '',
    ].join(' ')

    return SENSITIVE_ATTR_RE.test(identitySignals)
  }

  function findEditableTarget(node) {
    let el = node instanceof Element ? node : node?.parentElement
    if (!el || !el.isConnected) return null

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      return isSensitiveInput(el) ? null : el
    }

    if (el.isContentEditable) {
      while (el.parentElement && el.parentElement.isContentEditable) {
        el = el.parentElement
      }
      if (isSensitiveInput(el)) {
        return null
      }
      return el
    }

    return null
  }

  function extractContext(el) {
    let textBeforeCursor = ''

    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const value = String(el.value || '')
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : value.length
      textBeforeCursor = value.slice(Math.max(0, end - 120), end)
    } else if (el.isContentEditable) {
      const sel = window.getSelection()
      if (sel && sel.rangeCount > 0 && sel.anchorNode && el.contains(sel.anchorNode)) {
        if (sel.anchorNode.nodeType === Node.TEXT_NODE && sel.anchorOffset >= 120) {
          const data = sel.anchorNode.data || ''
          textBeforeCursor = data.slice(sel.anchorOffset - 120, sel.anchorOffset)
        } else {
          try {
            const parentBlock =
              sel.anchorNode.nodeType === Node.ELEMENT_NODE
                ? sel.anchorNode.closest('p, div, li')
                : sel.anchorNode.parentElement?.closest('p, div, li')
            const scope = parentBlock && el.contains(parentBlock) ? parentBlock : el
            const range = document.createRange()
            range.setStart(scope, 0)
            range.setEnd(sel.anchorNode, sel.anchorOffset)
            const full = range.toString()
            textBeforeCursor = full.slice(Math.max(0, full.length - 120))
          } catch {
            if (sel.anchorNode.nodeType === Node.TEXT_NODE) {
              const data = sel.anchorNode.data || ''
              textBeforeCursor = data.slice(Math.max(0, sel.anchorOffset - 120), sel.anchorOffset)
            }
          }
        }
      }
    }

    const match = textBeforeCursor.match(WORD_TAIL_RE)
    const currentWord = match ? match[1] : ''
    const languageHint =
      el.getAttribute?.('lang') ||
      document.documentElement?.lang ||
      navigator.language ||
      ''

    return {
      textBeforeCursor,
      currentWord,
      languageHint,
    }
  }

  function sendTypingMessage(type, payload = {}) {
    try {
      browser.runtime.sendMessage({
        scope: 'typing_assistant',
        type,
        payload,
      })
    } catch {
      // Ignore extension context invalidation on unload
    }
  }

  function sendContext(type, force = false) {
    if (!activeEditable || !activeEditable.isConnected || isSensitiveInput(activeEditable)) {
      return
    }

    const ctx = extractContext(activeEditable)
    const key = `${ctx.textBeforeCursor}\0${ctx.currentWord}`
    if (!force && key === lastSentKey) {
      return
    }
    lastSentKey = key
    sendTypingMessage(type, ctx)
  }

  function scheduleContext(force = false, delayMs = 45) {
    clearTimeout(contextTimer)
    contextTimer = setTimeout(() => {
      if (!activeEditable || isComposing) return
      sendContext('typing_context', force)
    }, delayMs)
  }

  function clearTypingSession(notifyBlur = true) {
    clearTimeout(blurTimer)
    clearTimeout(contextTimer)
    clearTimeout(postActionTimer)
    const wasActive = Boolean(activeEditable)
    activeEditable = null
    isComposing = false
    lastSentKey = ''
    if (notifyBlur && wasActive) {
      sendTypingMessage('typing_blur')
    }
  }

  function placeCaretAtEnd(el, sel) {
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    sel.removeAllRanges()
    sel.addRange(range)
  }

  function insertIntoTextControl(el, text, replaceLength) {
    const val = String(el.value || '')
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : val.length
    const baseStart = typeof el.selectionStart === 'number' ? el.selectionStart : end
    const start = Math.max(0, baseStart - Math.max(0, replaceLength))

    el.setSelectionRange(start, end)
    const prevVal = el.value

    let ok = false
    try {
      ok = document.execCommand('insertText', false, text)
    } catch {
      ok = false
    }

    if (!ok || el.value === prevVal) {
      el.setRangeText(text, start, end, 'end')
      el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertText',
          data: text,
        })
      )
    }
  }

  function insertIntoContentEditable(el, text, replaceLength) {
    const sel = window.getSelection()
    if (!sel) return

    if (sel.rangeCount === 0 || !sel.anchorNode || !el.contains(sel.anchorNode)) {
      placeCaretAtEnd(el, sel)
    }

    if (replaceLength > 0) {
      if (
        sel.isCollapsed &&
        sel.anchorNode?.nodeType === Node.TEXT_NODE &&
        sel.anchorOffset >= replaceLength
      ) {
        const range = document.createRange()
        range.setStart(sel.anchorNode, sel.anchorOffset - replaceLength)
        range.setEnd(sel.anchorNode, sel.anchorOffset)
        sel.removeAllRanges()
        sel.addRange(range)
      } else if (typeof sel.modify === 'function') {
        for (let i = 0; i < replaceLength; i++) {
          sel.modify('extend', 'backward', 'character')
        }
      }
    }

    let ok = false
    try {
      ok = document.execCommand('insertText', false, text)
    } catch {
      ok = false
    }

    if (!ok && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      const beforeEvent = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text,
      })
      if (el.dispatchEvent(beforeEvent)) {
        range.deleteContents()
        const textNode = document.createTextNode(text)
        range.insertNode(textNode)
        const collapsed = document.createRange()
        collapsed.setStartAfter(textNode)
        collapsed.collapse(true)
        sel.removeAllRanges()
        sel.addRange(collapsed)
        el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertText',
            data: text,
          })
        )
      }
    }
  }

  document.addEventListener(
    'compositionstart',
    () => {
      if (!activeEditable) return
      isComposing = true
      clearTimeout(contextTimer)
    },
    true
  )

  document.addEventListener(
    'compositionend',
    () => {
      if (!activeEditable) return
      isComposing = false
      scheduleContext(true, 10)
    },
    true
  )

  document.addEventListener(
    'focusin',
    event => {
      clearTimeout(blurTimer)
      const target =
        findEditableTarget(getDeepActiveElement()) || findEditableTarget(event.target)

      if (!target) {
        if (activeEditable) {
          clearTypingSession(true)
        }
        return
      }

      clearTimeout(contextTimer)
      activeEditable = target
      isComposing = false
      lastSentKey = ''
      sendContext('typing_focus', true)
    },
    true
  )

  document.addEventListener(
    'input',
    () => {
      if (!activeEditable || isComposing) return
      scheduleContext(false, 45)
    },
    true
  )

  document.addEventListener(
    'mouseup',
    () => {
      if (!activeEditable || isComposing) return
      scheduleContext(false, 45)
    },
    true
  )

  document.addEventListener(
    'keyup',
    event => {
      if (!activeEditable || isComposing) return
      if (!NAV_KEYS.has(event.key)) return
      scheduleContext(false, 45)
    },
    true
  )

  document.addEventListener(
    'selectionchange',
    () => {
      if (!activeEditable || isComposing) return
      const currentTarget = findEditableTarget(getDeepActiveElement())
      if (!currentTarget || currentTarget !== activeEditable) return
      scheduleContext(false, 45)
    },
    true
  )

  document.addEventListener(
    'focusout',
    () => {
      clearTimeout(blurTimer)
      blurTimer = setTimeout(() => {
        const nextTarget = findEditableTarget(getDeepActiveElement())
        if (!nextTarget) {
          clearTypingSession(true)
        }
      }, 120)
    },
    true
  )

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTypingSession(true)
    }
  })

  window.addEventListener('pagehide', () => {
    clearTypingSession(true)
  })

  browser.runtime.onMessage.addListener(message => {
    if (message?.scope !== 'typing_assistant_action') return

    const deepTarget = findEditableTarget(getDeepActiveElement())
    const fallbackTarget =
      activeEditable && activeEditable.isConnected && !isSensitiveInput(activeEditable)
        ? activeEditable
        : null
    const target = deepTarget || fallbackTarget
    if (!target) return

    clearTimeout(blurTimer)
    activeEditable = target
    isComposing = false

    const text = typeof message.text === 'string' ? message.text : ''
    if (!text) return
    const replaceLength =
      typeof message.replaceLength === 'number' && message.replaceLength > 0
        ? Math.floor(message.replaceLength)
        : 0

    try {
      target.focus({ preventScroll: true })
    } catch {
      target.focus()
    }

    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      insertIntoTextControl(target, text, replaceLength)
    } else if (target.isContentEditable) {
      insertIntoContentEditable(target, text, replaceLength)
    }

    clearTimeout(postActionTimer)
    postActionTimer = setTimeout(() => {
      if (!activeEditable || !activeEditable.isConnected) return
      lastSentKey = ''
      sendContext('typing_context', true)
    }, 25)
  })
})()
