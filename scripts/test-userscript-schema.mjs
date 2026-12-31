#!/usr/bin/env node
import assert from 'node:assert/strict'
import {
  ALLOWED_SYMBOLS,
  MAX_LAYOUT_ITEMS,
  domainToMatchPatterns,
  normalizeAllowedDomain,
  sanitizeAllowedDomains,
  validateUserscriptLayout,
  validateUserscriptUpdate,
} from '../browser-addon/src/userscriptSchema.js'
import {
  getCachedFaviconBase64,
  isCacheableFaviconUrl,
} from '../browser-addon/src/faviconCache.js'

// 1. Domain normalization & allowlist sanitization
assert.equal(normalizeAllowedDomain('https://WWW.YouTube.com/watch?v=123'), 'www.youtube.com')
assert.equal(normalizeAllowedDomain('open.spotify.com:443/track/1'), 'open.spotify.com')
assert.equal(normalizeAllowedDomain('localhost:3000'), 'localhost')
assert.equal(normalizeAllowedDomain('javascript:alert(1)'), null)
assert.equal(normalizeAllowedDomain('*.youtube.com'), null)
assert.equal(normalizeAllowedDomain(''), null)

assert.deepEqual(
  sanitizeAllowedDomains([
    'https://www.youtube.com/watch',
    'WWW.YOUTUBE.COM',
    'invalid host!',
    'music.youtube.com',
  ]),
  ['www.youtube.com', 'music.youtube.com']
)
assert.deepEqual(domainToMatchPatterns('www.youtube.com'), [
  'https://www.youtube.com/*',
  'http://www.youtube.com/*',
])
console.log('PASS 1/5: domain allowlist normalization & sanitization')

// 2. Valid Userscript layout including slider duration & CC symbols
assert.equal(ALLOWED_SYMBOLS.size, 21)
assert.equal(ALLOWED_SYMBOLS.has('captions.bubble'), true)
assert.equal(ALLOWED_SYMBOLS.has('captions.bubble.fill'), true)

const validRes = validateUserscriptLayout([
  { type: 'button', name: 'yt-play', label: '', symbol: 'play.fill', width: 36 },
  {
    type: 'slider',
    name: 'yt-scrub',
    label: '0:24',
    value: 1.5, // should clamp to 1
    duration: 320,
    color: '#ff2d20',
  },
  {
    type: 'button',
    name: 'yt-cc',
    label: '   This label is intentionally longer than forty characters to verify truncation   ',
    symbol: 'captions.bubble.fill',
    bezelColor: '#cc0000',
    width: 999, // should clamp to 280
    enabled: true,
    extraUntrustedProp: 'strip-me',
  },
  {
    type: 'popover',
    name: 'yt-more',
    label: 'More',
    popoverItems: [{ type: 'button', name: 'yt-home', label: '', symbol: 'house', width: 36 }],
  },
])
assert.equal(validRes.ok, true)
assert.equal(validRes.layout.length, 4)
assert.equal(validRes.layout[1].value, 1)
assert.equal(validRes.layout[1].duration, 320)
assert.equal(validRes.layout[2].width, 280)
assert.equal(validRes.layout[2].label.length, 40)
assert.equal('extraUntrustedProp' in validRes.layout[2], false)
console.log('PASS 2/5: valid Userscript layout sanitization & clamping')

// 3. Reject forbidden __global_* names, unsupported types, bad symbols, nested popovers, oversized arrays
assert.equal(
  validateUserscriptLayout([{ type: 'button', name: '__global_close_tab', label: 'X' }]).ok,
  false
)
assert.equal(
  validateUserscriptLayout([
    {
      type: 'segmented',
      name: 'seg',
      segments: [{ name: '__global_new_tab', symbol: 'plus' }],
    },
  ]).ok,
  false
)
assert.equal(
  validateUserscriptLayout([
    {
      type: 'popover',
      name: 'pop',
      popoverItems: [{ type: 'button', name: '__global_mute_tab', label: 'M' }],
    },
  ]).ok,
  false
)
assert.equal(
  validateUserscriptLayout([{ type: 'scrubber', name: 'tabs', items: [] }]).ok,
  false
)
assert.equal(
  validateUserscriptLayout([
    {
      type: 'popover',
      name: 'outer',
      popoverItems: [
        {
          type: 'popover',
          name: 'inner',
          popoverItems: [{ type: 'button', name: 'b1', label: 'B' }],
        },
      ],
    },
  ]).ok,
  false
)
assert.equal(
  validateUserscriptLayout([{ type: 'button', name: 'b1', symbol: 'terminal.fill' }]).ok,
  false
)
assert.equal(
  validateUserscriptLayout([{ type: 'button', name: 'b1', bezelColor: 'red' }]).ok,
  false
)
const oversized = Array.from({ length: MAX_LAYOUT_ITEMS + 1 }, (_, i) => ({
  type: 'button',
  name: `b-${i}`,
  label: `B${i}`,
}))
assert.equal(validateUserscriptLayout(oversized).ok, false)
console.log('PASS 3/5: security rejections (__global_*, scrubber, nested popover, bounds)')

// 4. Update item validation
const validUpdate = validateUserscriptUpdate('yt-cc', {
  symbol: 'captions.bubble',
  bezelColor: '',
  enabled: false,
  duration: 180,
  value: -0.5,
})
assert.equal(validUpdate.ok, true)
assert.equal(validUpdate.values.bezelColor, '')
assert.equal(validUpdate.values.value, 0)
assert.equal(validUpdate.values.duration, 180)
assert.equal(validateUserscriptUpdate('__global_reload', { symbol: 'xmark' }).ok, false)
assert.equal(validateUserscriptUpdate('yt-cc', {}).ok, false)
assert.equal(validateUserscriptUpdate('yt-cc', { duration: -5 }).ok, false)
console.log('PASS 4/5: Userscript update_item validation')

// 5. Non-blocking favicon cache helpers
assert.equal(isCacheableFaviconUrl('https://github.com/favicon.ico'), true)
assert.equal(isCacheableFaviconUrl('chrome://branding/content/icon32.png'), false)
assert.equal(isCacheableFaviconUrl('resource://gre-resources/icon.png'), false)
assert.equal(getCachedFaviconBase64('https://example.com/uncached.png'), null)
console.log('PASS 5/5: non-blocking favicon cache helpers')
