/**
 * Strict schema validation & sanitization for the Opt-in Userscript JSON Bridge.
 * Zero code execution: accepts data-only layout specs within strict bounds and
 * blocks global browser actions (__global_*).
 */

export const PROTOCOL_VERSION = 1

export const ALLOWED_SYMBOLS = new Set([
  'chevron.left',
  'chevron.right',
  'arrow.clockwise',
  'xmark',
  'plus',
  'arrow.uturn.backward',
  'speaker.wave.2.fill',
  'speaker.slash.fill',
  'pin.fill',
  'rectangle.stack',
  'play.rectangle',
  'play.rectangle.fill',
  'face.smiling',
  'house',
  'play.fill',
  'pause.fill',
  'gobackward.10',
  'goforward.10',
  'globe',
  'captions.bubble',
  'captions.bubble.fill',
])

export const ALLOWED_COMPONENT_TYPES = new Set([
  'button',
  'slider',
  'label',
  'spacer',
  'segmented',
  'popover',
])

export const ALLOWED_SPACER_SIZES = new Set(['small', 'large', 'flexible'])

export const MAX_LAYOUT_ITEMS = 12
export const MAX_POPOVER_ITEMS = 8
export const MAX_SEGMENTS = 4
export const MAX_LABEL_LENGTH = 40
export const MAX_ALLOWED_DOMAINS = 50
export const MIN_BUTTON_WIDTH = 24
export const MAX_BUTTON_WIDTH = 280

const NAME_REGEX = /^[a-zA-Z0-9._-]{1,64}$/
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/
const HOSTNAME_REGEX =
  /^(?:localhost|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)$/

export function normalizeAllowedDomain(raw) {
  if (typeof raw !== 'string') return null
  let value = raw.trim().toLowerCase()
  if (!value) return null

  if (value.includes('://')) {
    try {
      value = new URL(value).hostname.toLowerCase()
    } catch {
      return null
    }
  } else {
    value = value.split('/')[0].split('?')[0].split('#')[0]
    value = value.replace(/:\d+$/, '')
  }

  value = value.replace(/\.$/, '')
  if (!value || value.length > 253 || !HOSTNAME_REGEX.test(value)) {
    return null
  }
  return value
}

export function sanitizeAllowedDomains(rawList) {
  if (!Array.isArray(rawList)) return []
  const unique = []
  const seen = new Set()
  for (const item of rawList) {
    const normalized = normalizeAllowedDomain(item)
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized)
      unique.push(normalized)
      if (unique.length >= MAX_ALLOWED_DOMAINS) break
    }
  }
  return unique
}

export function domainToMatchPatterns(domain) {
  const normalized = normalizeAllowedDomain(domain)
  if (!normalized) return []
  return [`https://${normalized}/*`, `http://${normalized}/*`]
}

export function isValidComponentName(name) {
  return (
    typeof name === 'string' &&
    NAME_REGEX.test(name) &&
    !name.startsWith('__global_')
  )
}

function sanitizeLabel(raw) {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') return null
  const clean = raw.replace(/[\r\n\t]+/g, ' ').trim()
  return clean.slice(0, MAX_LABEL_LENGTH)
}

function sanitizeColor(raw, allowEmpty = false) {
  if (raw === undefined) return undefined
  if (raw === '' && allowEmpty) return ''
  if (typeof raw !== 'string' || !HEX_COLOR_REGEX.test(raw)) return null
  return raw
}

function sanitizeSymbol(raw) {
  if (raw === undefined) return undefined
  if (typeof raw !== 'string' || !ALLOWED_SYMBOLS.has(raw)) return null
  return raw
}

function sanitizeWidth(raw) {
  if (raw === undefined) return undefined
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  return Math.min(MAX_BUTTON_WIDTH, Math.max(MIN_BUTTON_WIDTH, Math.round(raw)))
}

function sanitizeSegment(rawSeg) {
  if (!rawSeg || typeof rawSeg !== 'object') {
    return { ok: false, error: 'Segment must be an object' }
  }
  if (!isValidComponentName(rawSeg.name)) {
    return { ok: false, error: 'Invalid or forbidden segment name' }
  }

  const label = sanitizeLabel(rawSeg.label)
  if (label === null) return { ok: false, error: 'Invalid segment label' }

  const symbol = sanitizeSymbol(rawSeg.symbol)
  if (symbol === null) return { ok: false, error: 'Unsupported segment symbol' }

  const width = sanitizeWidth(rawSeg.width)
  if (width === null) return { ok: false, error: 'Invalid segment width' }

  if (rawSeg.enabled !== undefined && typeof rawSeg.enabled !== 'boolean') {
    return { ok: false, error: 'Invalid segment enabled flag' }
  }

  return {
    ok: true,
    segment: {
      name: rawSeg.name,
      ...(label !== undefined ? { label } : {}),
      ...(symbol !== undefined ? { symbol } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(rawSeg.enabled !== undefined ? { enabled: rawSeg.enabled } : {}),
    },
  }
}

function sanitizeComponent(rawItem, depth = 0) {
  if (!rawItem || typeof rawItem !== 'object') {
    return { ok: false, error: 'Component must be an object' }
  }

  const type = rawItem.type
  if (typeof type !== 'string' || !ALLOWED_COMPONENT_TYPES.has(type)) {
    return { ok: false, error: `Unsupported component type: ${String(type)}` }
  }

  if (!isValidComponentName(rawItem.name)) {
    return { ok: false, error: 'Invalid or forbidden component name' }
  }

  if (type === 'popover' && depth > 0) {
    return { ok: false, error: 'Nested popovers are not allowed' }
  }

  switch (type) {
    case 'button': {
      const label = sanitizeLabel(rawItem.label)
      if (label === null) return { ok: false, error: 'Invalid button label' }

      const symbol = sanitizeSymbol(rawItem.symbol)
      if (symbol === null) return { ok: false, error: 'Unsupported button symbol' }

      const color = sanitizeColor(rawItem.color)
      if (color === null) return { ok: false, error: 'Invalid button color' }

      const bezelColor = sanitizeColor(rawItem.bezelColor)
      if (bezelColor === null) {
        return { ok: false, error: 'Invalid button bezelColor' }
      }

      const width = sanitizeWidth(rawItem.width)
      if (width === null) return { ok: false, error: 'Invalid button width' }

      if (rawItem.enabled !== undefined && typeof rawItem.enabled !== 'boolean') {
        return { ok: false, error: 'Invalid button enabled flag' }
      }

      return {
        ok: true,
        item: {
          type: 'button',
          name: rawItem.name,
          label: label ?? '',
          ...(symbol !== undefined ? { symbol } : {}),
          ...(color !== undefined ? { color } : {}),
          ...(bezelColor !== undefined ? { bezelColor } : {}),
          ...(width !== undefined ? { width } : {}),
          ...(rawItem.enabled !== undefined ? { enabled: rawItem.enabled } : {}),
        },
      }
    }

    case 'slider': {
      const label = sanitizeLabel(rawItem.label)
      if (label === null) return { ok: false, error: 'Invalid slider label' }

      if (
        rawItem.value !== undefined &&
        (typeof rawItem.value !== 'number' || !Number.isFinite(rawItem.value))
      ) {
        return { ok: false, error: 'Invalid slider value' }
      }

      const value =
        rawItem.value !== undefined
          ? Math.min(1, Math.max(0, rawItem.value))
          : 0

      if (
        rawItem.duration !== undefined &&
        (typeof rawItem.duration !== 'number' ||
          !Number.isFinite(rawItem.duration) ||
          rawItem.duration <= 0)
      ) {
        return { ok: false, error: 'Invalid slider duration' }
      }

      const color = sanitizeColor(rawItem.color)
      if (color === null) return { ok: false, error: 'Invalid slider color' }

      return {
        ok: true,
        item: {
          type: 'slider',
          name: rawItem.name,
          ...(label !== undefined ? { label } : {}),
          value,
          ...(rawItem.duration !== undefined
            ? { duration: rawItem.duration }
            : {}),
          ...(color !== undefined ? { color } : {}),
        },
      }
    }

    case 'label': {
      const label = sanitizeLabel(rawItem.label)
      if (label === null) return { ok: false, error: 'Invalid label text' }
      const color = sanitizeColor(rawItem.color)
      if (color === null) return { ok: false, error: 'Invalid label color' }

      return {
        ok: true,
        item: {
          type: 'label',
          name: rawItem.name,
          label: label ?? '',
          ...(color !== undefined ? { color } : {}),
        },
      }
    }

    case 'spacer': {
      const size = rawItem.size ?? 'small'
      if (typeof size !== 'string' || !ALLOWED_SPACER_SIZES.has(size)) {
        return { ok: false, error: 'Invalid spacer size' }
      }
      return {
        ok: true,
        item: {
          type: 'spacer',
          name: rawItem.name,
          size,
        },
      }
    }

    case 'segmented': {
      if (
        !Array.isArray(rawItem.segments) ||
        rawItem.segments.length === 0 ||
        rawItem.segments.length > MAX_SEGMENTS
      ) {
        return {
          ok: false,
          error: `Segmented control must have 1..${MAX_SEGMENTS} segments`,
        }
      }
      const segments = []
      for (const seg of rawItem.segments) {
        const res = sanitizeSegment(seg)
        if (!res.ok) return res
        segments.push(res.segment)
      }
      return {
        ok: true,
        item: {
          type: 'segmented',
          name: rawItem.name,
          segments,
        },
      }
    }

    case 'popover': {
      const label = sanitizeLabel(rawItem.label)
      if (label === null) return { ok: false, error: 'Invalid popover label' }

      const symbol = sanitizeSymbol(rawItem.symbol)
      if (symbol === null) return { ok: false, error: 'Unsupported popover symbol' }

      const color = sanitizeColor(rawItem.color)
      if (color === null) return { ok: false, error: 'Invalid popover color' }

      const bezelColor = sanitizeColor(rawItem.bezelColor)
      if (bezelColor === null) {
        return { ok: false, error: 'Invalid popover bezelColor' }
      }

      if (
        !Array.isArray(rawItem.popoverItems) ||
        rawItem.popoverItems.length === 0 ||
        rawItem.popoverItems.length > MAX_POPOVER_ITEMS
      ) {
        return {
          ok: false,
          error: `Popover must have 1..${MAX_POPOVER_ITEMS} items`,
        }
      }

      const popoverItems = []
      for (const child of rawItem.popoverItems) {
        const res = sanitizeComponent(child, depth + 1)
        if (!res.ok) return res
        popoverItems.push(res.item)
      }

      return {
        ok: true,
        item: {
          type: 'popover',
          name: rawItem.name,
          label: label ?? '',
          ...(symbol !== undefined ? { symbol } : {}),
          ...(color !== undefined ? { color } : {}),
          ...(bezelColor !== undefined ? { bezelColor } : {}),
          popoverItems,
        },
      }
    }

    default:
      return { ok: false, error: 'Unsupported component type' }
  }
}

export function validateUserscriptLayout(rawLayout) {
  if (!Array.isArray(rawLayout)) {
    return { ok: false, error: 'Layout must be an array' }
  }
  if (rawLayout.length > MAX_LAYOUT_ITEMS) {
    return {
      ok: false,
      error: `Layout cannot exceed ${MAX_LAYOUT_ITEMS} items`,
    }
  }

  const sanitized = []
  for (const rawItem of rawLayout) {
    const res = sanitizeComponent(rawItem, 0)
    if (!res.ok) return res
    sanitized.push(res.item)
  }

  return { ok: true, layout: sanitized }
}

export function validateUserscriptUpdate(rawName, rawValues) {
  if (!isValidComponentName(rawName)) {
    return { ok: false, error: 'Invalid or forbidden update item name' }
  }
  if (!rawValues || typeof rawValues !== 'object' || Array.isArray(rawValues)) {
    return { ok: false, error: 'Update values must be an object' }
  }

  const values = {}

  if (rawValues.label !== undefined) {
    const label = sanitizeLabel(rawValues.label)
    if (label === null) return { ok: false, error: 'Invalid update label' }
    values.label = label
  }

  if (rawValues.symbol !== undefined) {
    const symbol = sanitizeSymbol(rawValues.symbol)
    if (symbol === null) return { ok: false, error: 'Unsupported update symbol' }
    values.symbol = symbol
  }

  if (rawValues.color !== undefined) {
    const color = sanitizeColor(rawValues.color, true)
    if (color === null) return { ok: false, error: 'Invalid update color' }
    values.color = color
  }

  if (rawValues.bezelColor !== undefined) {
    const bezelColor = sanitizeColor(rawValues.bezelColor, true)
    if (bezelColor === null) {
      return { ok: false, error: 'Invalid update bezelColor' }
    }
    values.bezelColor = bezelColor
  }

  if (rawValues.enabled !== undefined) {
    if (typeof rawValues.enabled !== 'boolean') {
      return { ok: false, error: 'Invalid update enabled flag' }
    }
    values.enabled = rawValues.enabled
  }

  if (rawValues.value !== undefined) {
    if (
      typeof rawValues.value !== 'number' ||
      !Number.isFinite(rawValues.value)
    ) {
      return { ok: false, error: 'Invalid update value' }
    }
    values.value = Math.min(1, Math.max(0, rawValues.value))
  }

  if (rawValues.duration !== undefined) {
    if (
      typeof rawValues.duration !== 'number' ||
      !Number.isFinite(rawValues.duration) ||
      rawValues.duration <= 0
    ) {
      return { ok: false, error: 'Invalid update duration' }
    }
    values.duration = rawValues.duration
  }

  if (Object.keys(values).length === 0) {
    return { ok: false, error: 'Update values contained no valid fields' }
  }

  return { ok: true, name: rawName, values }
}
