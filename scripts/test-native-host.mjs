#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

const defaultBin = path.join(
  os.homedir(),
  'Library',
  'Application Support',
  'touchbar-browser-helper',
  'touchbar-browser-helper'
)
const binPath = process.argv[2] || defaultBin

const SAMPLE_FAVICON_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function encodeFrame(payloadString) {
  const body = Buffer.from(payloadString, 'utf8')
  const header = Buffer.alloc(4)
  header.writeUInt32LE(body.length, 0)
  return Buffer.concat([header, body])
}

function sendFrame(proc, objOrRaw) {
  const payload = typeof objOrRaw === 'string' ? objOrRaw : JSON.stringify(objOrRaw)
  proc.stdin.write(encodeFrame(payload))
}

function createFrameReader(proc) {
  let buffer = Buffer.alloc(0)
  const waiters = []

  function tryDrain() {
    while (waiters.length > 0 && buffer.length >= 4) {
      const length = buffer.readUInt32LE(0)
      if (buffer.length < 4 + length) return
      const payload = buffer.subarray(4, 4 + length).toString('utf8')
      buffer = buffer.subarray(4 + length)
      const { resolve } = waiters.shift()
      resolve(JSON.parse(payload))
    }
  }

  proc.stdout.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk])
    tryDrain()
  })

  return function readFrame(timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex(w => w.reject === wrappedReject)
        if (idx !== -1) waiters.splice(idx, 1)
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for Native Messaging frame`))
      }, timeoutMs)

      function wrappedResolve(value) {
        clearTimeout(timer)
        resolve(value)
      }

      function wrappedReject(err) {
        clearTimeout(timer)
        reject(err)
      }

      waiters.push({ resolve: wrappedResolve, reject: wrappedReject })
      tryDrain()
    })
  }
}

function assertPong(pong) {
  assert.equal(pong.type, 'ping')
  assert.equal(pong.success, true)
  assert.equal(pong.value, 'pong')
  assert.equal(pong.protocolVersion, 1)
  assert.equal(pong.platform, 'macos')
  assert.equal(Array.isArray(pong.capabilities), true)
  assert.equal(pong.capabilities.includes('tabs'), true)
  assert.equal(pong.capabilities.includes('media'), true)
  assert.equal(pong.capabilities.includes('typing'), true)
  assert.equal(pong.capabilities.includes('emoji'), true)
}

async function run() {
  console.log(`Testing Native Messaging helper: ${binPath}`)
  const proc = spawn(binPath, [], { stdio: ['pipe', 'pipe', 'pipe'] })

  let stderrLog = ''
  proc.stderr.on('data', chunk => {
    stderrLog += chunk.toString('utf8')
  })

  const exitPromise = new Promise(resolve => {
    proc.on('exit', (code, signal) => resolve({ code, signal }))
  })

  const readFrame = createFrameReader(proc)

  // 1. ping -> pong (Protocol v1 capabilities handshake)
  sendFrame(proc, { type: 'ping' })
  const pong = await readFrame()
  assertPong(pong)
  console.log('PASS 1/9: ping -> pong (Protocol v1 capabilities)')

  // 2. malformed JSON -> success: false
  sendFrame(proc, '{not-json')
  const malformed = await readFrame()
  assert.equal(malformed.success, false)
  console.log('PASS 2/9: malformed JSON -> error response')

  // 3. unknown type -> success: false
  sendFrame(proc, { type: 'unknown_type' })
  const unknown = await readFrame()
  assert.equal(unknown.type, 'unknown_type')
  assert.equal(unknown.success, false)
  console.log('PASS 3/9: unknown type -> error response')

  // 4. Phase 1 slider null + update + dismiss
  sendFrame(proc, {
    type: 'change_layout',
    layout: [
      { type: 'button', name: 'play', label: 'Play', icon: 'NSTouchBarPlayTemplate' },
      { type: 'slider', name: 'scrubber', label: '0:00', value: null, color: '#ff0000' },
    ],
  })
  sendFrame(proc, {
    type: 'update_item',
    name: 'scrubber',
    values: { label: '0:15', value: 0.25, color: '#00ff00' },
  })
  sendFrame(proc, { type: 'dismiss_touchbar' })
  sendFrame(proc, { type: 'ping' })
  const followUp1 = await readFrame()
  assertPong(followUp1)
  console.log('PASS 4/9: null slider layout, update_item, dismiss_touchbar')

  // 5. Edge clone config (glassStyle + replaceNative + fullWidth) + segmented + compact buttons + favicon scrubber
  sendFrame(proc, {
    type: 'set_config',
    autoPresent: true,
    replaceNative: true,
    fullWidth: false,
    glassStyle: true,
  })
  const globalLayoutBase = [
    {
      type: 'segmented',
      name: '__global_nav_history',
      segments: [
        { name: '__global_back', symbol: 'chevron.left', width: 34, enabled: true },
        { name: '__global_forward', symbol: 'chevron.right', width: 34, enabled: false },
      ],
    },
    {
      type: 'button',
      name: '__global_reload',
      label: '',
      symbol: 'arrow.clockwise',
      width: 36,
    },
    { type: 'spacer', name: '__global_sep', size: 'small' },
    {
      type: 'scrubber',
      name: '__global_tabs',
      selectedIndex: 1,
      items: [
        { id: '1', label: 'Mozilla', favicon: SAMPLE_FAVICON_PNG, active: false },
        {
          id: '2',
          label: 'YouTube',
          favicon: SAMPLE_FAVICON_PNG,
          symbol: 'speaker.wave.2.fill',
          active: true,
        },
        { id: '3', label: 'GitHub', active: false },
        { id: '4', label: 'Docs', active: false },
        { id: '5', label: 'Inbox', symbol: 'pin.fill', active: false },
      ],
    },
    {
      type: 'button',
      name: '__global_new_tab',
      label: '',
      symbol: 'plus',
      width: 36,
    },
  ]
  sendFrame(proc, { type: 'change_layout', layout: globalLayoutBase })
  sendFrame(proc, {
    type: 'set_config',
    autoPresent: true,
    replaceNative: true,
    fullWidth: true,
    glassStyle: true,
  })
  console.log('PASS 5/9: Dark Glass config (glassStyle/replaceNative/fullWidth) + segmented + scrubber')

  // 6. In-place layout reconciliation (same structure -> animated pill slide & button update) + glassStyle toggle
  const switchedTabLayout = [
    {
      type: 'segmented',
      name: '__global_nav_history',
      segments: [
        { name: '__global_back', symbol: 'chevron.left', width: 34, enabled: true },
        { name: '__global_forward', symbol: 'chevron.right', width: 34, enabled: true },
      ],
    },
    {
      type: 'button',
      name: '__global_reload',
      label: '',
      symbol: 'xmark',
      width: 36,
    },
    { type: 'spacer', name: '__global_sep', size: 'small' },
    {
      type: 'scrubber',
      name: '__global_tabs',
      selectedIndex: 0,
      items: [
        { id: '1', label: 'Mozilla', favicon: SAMPLE_FAVICON_PNG, active: true },
        { id: '2', label: 'YouTube', favicon: SAMPLE_FAVICON_PNG, symbol: 'speaker.wave.2.fill', active: false },
        { id: '3', label: 'GitHub', active: false },
        { id: '4', label: 'Docs', active: false },
        { id: '5', label: 'Inbox', symbol: 'pin.fill', active: false },
      ],
    },
    {
      type: 'button',
      name: '__global_new_tab',
      label: '',
      symbol: 'plus',
      width: 36,
    },
  ]
  sendFrame(proc, { type: 'change_layout', layout: switchedTabLayout })
  sendFrame(proc, {
    type: 'update_item',
    name: '__global_reload',
    values: { symbol: 'arrow.clockwise' },
  })
  sendFrame(proc, { type: 'set_config', glassStyle: false })
  sendFrame(proc, { type: 'set_config', glassStyle: true })
  console.log('PASS 6/9: in-place layout reconciliation + glassStyle toggle (false -> true)')

  // 7. Rapid scrubber title update + tab count churn (regression for NSScrubber orphan view) + media layout + ping
  sendFrame(proc, {
    type: 'update_item',
    name: '__global_tabs',
    values: {
      selectedIndex: 0,
      items: [{ id: '1', label: 'Tab mới', active: true }],
    },
  })
  sendFrame(proc, {
    type: 'update_item',
    name: '__global_tabs',
    values: {
      selectedIndex: 0,
      items: [
        { id: '1', label: 'Reddit - The heart of the internet', favicon: SAMPLE_FAVICON_PNG, active: true },
      ],
    },
  })
  sendFrame(proc, {
    type: 'update_item',
    name: '__global_tabs',
    values: {
      selectedIndex: 1,
      items: [
        { id: '1', label: 'Tab mới', active: false },
        { id: '2', label: 'Reddit - The heart of the internet', favicon: SAMPLE_FAVICON_PNG, active: true },
      ],
    },
  })
  sendFrame(proc, {
    type: 'update_item',
    name: '__global_tabs',
    values: {
      selectedIndex: 0,
      items: [
        { id: '2', label: 'Antigravity ju...', favicon: SAMPLE_FAVICON_PNG, active: true },
      ],
    },
  })
  sendFrame(proc, {
    type: 'update_item',
    name: '__global_tabs',
    values: {
      selectedIndex: 4,
      items: [
        { id: '1', label: 'Reddit', active: false },
        { id: '2', label: 'YouTube', active: false },
        { id: '3', label: 'Reddit - The heart of the internet', active: false },
        { id: '4', label: 'Sinh viên - Trang chủ', active: false },
        { id: '5', label: 'GitHub', active: true },
        { id: '6', label: 'Tổng hợp những thứ hay ho', active: false },
      ],
    },
  })
  sendFrame(proc, {
    type: 'update_item',
    name: '__global_tabs',
    values: {
      selectedIndex: 3,
      items: [
        { id: '1', label: 'Reddit', active: false },
        { id: '2', label: 'YouTube', active: false },
        { id: '3', label: 'Reddit - The heart of the internet', active: false },
        { id: '4', label: 'Sinh viên - Trang chủ', active: true },
        { id: '5', label: 'GitHub', active: false },
        { id: '6', label: 'Tổng hợp những thứ hay ho', active: false },
      ],
    },
  })
  sendFrame(proc, {
    type: 'change_layout',
    layout: [
      {
        type: 'button',
        name: 'media-playpause',
        label: '',
        symbol: 'pause.fill',
        width: 36,
      },
      {
        type: 'slider',
        name: 'playback-slider',
        label: '1:23',
        value: 0.4,
        duration: 207,
        color: '#ff2d20',
      },
      {
        type: 'button',
        name: 'media-captions',
        label: '',
        symbol: 'captions.bubble.fill',
        bezelColor: '#cc0000',
        enabled: true,
        width: 36,
      },
      {
        type: 'button',
        name: 'media-back-10',
        label: '',
        symbol: 'gobackward.10',
        width: 36,
      },
      {
        type: 'button',
        name: 'media-fwd-10',
        label: '',
        symbol: 'goforward.10',
        width: 36,
      },
    ],
  })
  sendFrame(proc, {
    type: 'update_item',
    name: 'playback-slider',
    values: { label: '0:00', value: 0.0, duration: 207 },
  })
  sendFrame(proc, {
    type: 'update_item',
    name: 'media-captions',
    values: { symbol: 'captions.bubble', bezelColor: '' },
  })
  sendFrame(proc, { type: 'set_config', glassStyle: false })
  sendFrame(proc, {
    type: 'update_item',
    name: 'playback-slider',
    values: { label: '3:27', value: 1.0, duration: 207 },
  })
  sendFrame(proc, { type: 'set_config', glassStyle: true })
  sendFrame(proc, { type: 'dismiss_touchbar' })
  sendFrame(proc, { type: 'ping' })
  const followUp2 = await readFrame()
  assertPong(followUp2)
  console.log('PASS 7/9: scrubber churn + new Media Slider (Classic & Glass, duration) + YouTube CC + ping')

  // 8. Typing suggestions (EN + VI), Emoji picker expansion, background layout + glass toggle, blur
  sendFrame(proc, {
    type: 'typing_focus',
    textBeforeCursor: '',
    currentWord: '',
    languageHint: 'en-US',
  })
  sendFrame(proc, {
    type: 'typing_context',
    textBeforeCursor: 'fire',
    currentWord: 'fire',
    languageHint: 'en-US',
  })
  sendFrame(proc, {
    type: 'typing_focus',
    textBeforeCursor: 'Cảm ơn ',
    currentWord: '',
    languageHint: 'vi',
  })
  sendFrame(proc, {
    type: 'typing_context',
    textBeforeCursor: 'Cảm ơn ch',
    currentWord: 'ch',
    languageHint: 'vi',
  })
  sendFrame(proc, {
    type: 'typing_expand',
    emojiOnly: true,
  })
  sendFrame(proc, {
    type: 'change_layout',
    layout: [
      { type: 'button', name: '__global_back', label: '', symbol: 'chevron.left', width: 34 },
      { type: 'button', name: '__global_open_typing', label: '', symbol: 'face.smiling', width: 36 },
    ],
  })
  sendFrame(proc, { type: 'set_config', glassStyle: false })
  sendFrame(proc, { type: 'set_config', glassStyle: true })
  sendFrame(proc, {
    type: 'typing_expand',
    emojiOnly: false,
    textBeforeCursor: 'Cảm ơn em ',
    currentWord: '',
    languageHint: 'vi',
  })
  sendFrame(proc, { type: 'typing_blur' })
  sendFrame(proc, { type: 'dismiss_touchbar' })
  sendFrame(proc, { type: 'ping' })
  const typingPing = await readFrame()
  assertPong(typingPing)
  console.log('PASS 8/9: typing_focus (EN/VI) + typing_context + emoji picker expand + glass toggle + typing_blur + ping')

  // 9. EOF clean exit within 3s
  const startMs = Date.now()
  proc.stdin.end()

  const exitResult = await Promise.race([
    exitPromise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Helper failed to exit within 3000ms after stdin EOF')), 3000)
    ),
  ])
  const elapsedMs = Date.now() - startMs
  assert.equal(exitResult.code, 0, `Expected exit code 0, got ${JSON.stringify(exitResult)}; stderr=${stderrLog}`)
  assert.equal(exitResult.signal, null)
  console.log(`PASS 9/9: EOF clean exit with code 0 in ${elapsedMs}ms`)
}

run().catch(err => {
  console.error('TEST FAILED:', err)
  process.exit(1)
})
