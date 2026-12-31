const MAX_CACHE = 150
const cache = new Map()
const inFlight = new Map()

function setCached(key, value) {
  if (cache.size >= MAX_CACHE) {
    const oldestKey = cache.keys().next().value
    if (oldestKey !== undefined) {
      cache.delete(oldestKey)
    }
  }
  cache.set(key, value)
}

export function isCacheableFaviconUrl(favIconUrl) {
  return Boolean(
    favIconUrl &&
      typeof favIconUrl === 'string' &&
      !favIconUrl.startsWith('chrome://') &&
      !favIconUrl.startsWith('resource://')
  )
}

export function getCachedFaviconBase64(favIconUrl) {
  if (!isCacheableFaviconUrl(favIconUrl)) {
    return null
  }
  return cache.has(favIconUrl) ? cache.get(favIconUrl) : null
}

export function hasFaviconCacheEntry(favIconUrl) {
  if (!isCacheableFaviconUrl(favIconUrl)) {
    return true
  }
  return cache.has(favIconUrl)
}

export async function getFaviconBase64(favIconUrl) {
  if (!isCacheableFaviconUrl(favIconUrl)) {
    return null
  }

  if (cache.has(favIconUrl)) {
    return cache.get(favIconUrl)
  }

  if (inFlight.has(favIconUrl)) {
    return inFlight.get(favIconUrl)
  }

  const promise = new Promise(resolve => {
    let settled = false
    const finish = value => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }

    const timer = setTimeout(() => {
      finish(null)
    }, 1500)

    const img = new Image()
    img.crossOrigin = 'anonymous'

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 32
        canvas.height = 32
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          finish(null)
          return
        }
        ctx.clearRect(0, 0, 32, 32)
        ctx.drawImage(img, 0, 0, 32, 32)
        const dataUrl = canvas.toDataURL('image/png')
        const prefix = 'data:image/png;base64,'
        if (dataUrl.startsWith(prefix)) {
          finish(dataUrl.slice(prefix.length))
          return
        }
      } catch {
        // Fallback below if canvas is tainted
      }

      const prefix = 'data:image/png;base64,'
      if (favIconUrl.startsWith(prefix) && favIconUrl.length < 16000) {
        finish(favIconUrl.slice(prefix.length))
      } else {
        finish(null)
      }
    }

    img.onerror = () => {
      const prefix = 'data:image/png;base64,'
      if (favIconUrl.startsWith(prefix) && favIconUrl.length < 16000) {
        finish(favIconUrl.slice(prefix.length))
      } else {
        finish(null)
      }
    }

    img.src = favIconUrl
  }).finally(() => {
    inFlight.delete(favIconUrl)
  })

  inFlight.set(favIconUrl, promise)
  const base64 = await promise
  setCached(favIconUrl, base64)
  return base64
}

let warmNotifyTimer = null
let pendingWarmCallbacks = new Set()

function scheduleWarmNotification() {
  if (warmNotifyTimer !== null) return
  warmNotifyTimer = setTimeout(() => {
    warmNotifyTimer = null
    const callbacks = Array.from(pendingWarmCallbacks)
    pendingWarmCallbacks.clear()
    for (const cb of callbacks) {
      try {
        cb()
      } catch {
        // Ignore listener errors
      }
    }
  }, 120)
}

/**
 * Triggers non-blocking background loads for uncached favicon URLs and invokes
 * onLoaded (debounced) when one or more new favicons resolve.
 */
export function warmFavicons(favIconUrls, onLoaded) {
  if (!Array.isArray(favIconUrls) || favIconUrls.length === 0) return

  const uniqueMissing = new Set()
  for (const url of favIconUrls) {
    if (isCacheableFaviconUrl(url) && !cache.has(url)) {
      uniqueMissing.add(url)
    }
  }

  for (const url of uniqueMissing) {
    getFaviconBase64(url).then(base64 => {
      if (base64 && typeof onLoaded === 'function') {
        pendingWarmCallbacks.add(onLoaded)
        scheduleWarmNotification()
      }
    })
  }
}
