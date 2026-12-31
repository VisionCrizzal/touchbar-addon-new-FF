// ==UserScript==
// @name         Touch Bar: YouTube Smooth Player Hook
// @namespace    https://github.com/VisionCrizzal/touchbar-addon-new-FF
// @version      0.2.7
// @description  Hooks YouTube's internal #movie_player API (seekTo/playVideo/pauseVideo) via the Opt-in Userscript JSON Bridge for smooth Edge/Safari-like Touch Bar scrubbing, CC toggle, and -10s/+10s seek.
// @match        https://www.youtube.com/*
// @inject-into  content
// @grant        none
// @run-at       document-idle
// ==/UserScript==

;(function () {
  'use strict'

  const SOURCE_OUT = 'touchbar-userscript'
  const SOURCE_IN = 'touchbar-addon'
  const VERSION = 1

  let lastSyncAt = 0
  let currentVideo = null
  let cleanupFns = []
  let retryTimer = null

  function postBridge(payload) {
    window.postMessage(
      { source: SOURCE_OUT, version: VERSION, ...payload },
      window.location.origin
    )
  }

  function formatTimestamp(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
    const total = Math.floor(seconds)
    const hrs = Math.floor(total / 3600)
    const mins = Math.floor((total % 3600) / 60)
    const secs = total % 60
    const secStr = secs < 10 ? `0${secs}` : `${secs}`
    if (hrs > 0) {
      const minStr = mins < 10 ? `0${mins}` : `${mins}`
      return `${hrs}:${minStr}:${secStr}`
    }
    return `${mins}:${secStr}`
  }

  function getMoviePlayer() {
    const el =
      document.querySelector('#movie_player') ||
      document.querySelector('#shorts-player')
    if (!el) return null
    return el.wrappedJSObject || el
  }

  function readTime(video) {
    const player = getMoviePlayer()
    try {
      if (player && typeof player.getCurrentTime === 'function') {
        const t = Number(player.getCurrentTime())
        if (Number.isFinite(t) && t >= 0) return t
      }
    } catch {
      // Fallback to HTML5 video element
    }
    return Number.isFinite(video?.currentTime) ? video.currentTime : 0
  }

  function readDuration(video) {
    const player = getMoviePlayer()
    try {
      if (player && typeof player.getDuration === 'function') {
        const d = Number(player.getDuration())
        if (Number.isFinite(d) && d > 0) return d
      }
    } catch {
      // Fallback to HTML5 video element
    }
    return Number.isFinite(video?.duration) && video.duration > 0
      ? video.duration
      : undefined
  }

  function seekPlayer(video, targetSeconds) {
    const duration = readDuration(video)
    const clamped = duration
      ? Math.min(duration, Math.max(0, targetSeconds))
      : Math.max(0, targetSeconds)

    const player = getMoviePlayer()
    try {
      if (player && typeof player.seekTo === 'function') {
        player.seekTo(clamped, true)
        return clamped
      }
    } catch {
      // Fallback to HTML5 video element
    }

    if (video) {
      video.currentTime = clamped
    }
    return clamped
  }

  function togglePlayPause(video) {
    const player = getMoviePlayer()
    try {
      if (video.paused) {
        if (player && typeof player.playVideo === 'function') {
          player.playVideo()
          return
        }
        video.play().catch(() => {})
      } else {
        if (player && typeof player.pauseVideo === 'function') {
          player.pauseVideo()
          return
        }
        video.pause()
      }
    } catch {
      if (video.paused) video.play().catch(() => {})
      else video.pause()
    }
  }

  function getCaptionsButton() {
    return document.querySelector(
      '#movie_player .ytp-subtitles-button, .ytp-subtitles-button'
    )
  }

  function getCaptionsState() {
    const btn = getCaptionsButton()
    if (!btn) return { available: false, active: false }
    const hidden =
      btn.style.display === 'none' ||
      btn.getAttribute('aria-disabled') === 'true' ||
      Boolean(btn.disabled)
    const available = !hidden
    return {
      available,
      active: available && btn.getAttribute('aria-pressed') === 'true',
    }
  }

  function findVideo() {
    const selectors = [
      '#movie_player video.html5-main-video',
      '#shorts-player video.html5-main-video',
      'ytd-reel-video-renderer[is-active] video',
      'video',
    ]
    for (const sel of selectors) {
      const el = document.querySelector(sel)
      if (el && el.offsetWidth > 0 && el.offsetHeight > 0) return el
    }
    return document.querySelector('video')
  }

  function cleanup() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    while (cleanupFns.length > 0) {
      try {
        cleanupFns.pop()()
      } catch {
        // Ignore cleanup errors
      }
    }
    currentVideo = null
  }

  function renderLayout(video) {
    const cc = getCaptionsState()
    const time = readTime(video)
    const duration = readDuration(video)
    const ratio = duration ? Math.min(1, Math.max(0, time / duration)) : 0

    postBridge({
      type: 'change_layout',
      layout: [
        {
          type: 'button',
          name: 'yt-playpause',
          label: '',
          symbol: video.paused ? 'play.fill' : 'pause.fill',
          width: 36,
        },
        {
          type: 'slider',
          name: 'yt-slider',
          label: formatTimestamp(time),
          value: ratio,
          ...(duration ? { duration } : {}),
          color: '#ff2d20',
        },
        {
          type: 'button',
          name: 'yt-cc',
          label: '',
          symbol: cc.active ? 'captions.bubble.fill' : 'captions.bubble',
          ...(cc.active ? { bezelColor: '#cc0000' } : {}),
          enabled: cc.available,
          width: 36,
        },
        {
          type: 'button',
          name: 'yt-back-10',
          label: '',
          symbol: 'gobackward.10',
          width: 36,
        },
        {
          type: 'button',
          name: 'yt-fwd-10',
          label: '',
          symbol: 'goforward.10',
          width: 36,
        },
      ],
    })
  }

  function syncSlider(video, force = false, overrideTime = null) {
    const now = Date.now()
    if (!force && now - lastSyncAt < 250) return
    lastSyncAt = now
    const time = overrideTime !== null ? overrideTime : readTime(video)
    const duration = readDuration(video)
    const ratio = duration ? Math.min(1, Math.max(0, time / duration)) : 0
    postBridge({
      type: 'update_item',
      name: 'yt-slider',
      values: {
        label: formatTimestamp(time),
        value: ratio,
        ...(duration ? { duration } : {}),
      },
    })
  }

  let lastCCKey = ''
  function syncCC(force = false) {
    const cc = getCaptionsState()
    const key = `${cc.available}:${cc.active}`
    if (!force && key === lastCCKey) return
    lastCCKey = key
    postBridge({
      type: 'update_item',
      name: 'yt-cc',
      values: {
        symbol: cc.active ? 'captions.bubble.fill' : 'captions.bubble',
        bezelColor: cc.active ? '#cc0000' : '',
        enabled: cc.available,
      },
    })
  }

  function attach(attempt = 0) {
    const video = findVideo()
    if (!video) {
      if (attempt < 20) {
        retryTimer = setTimeout(() => {
          retryTimer = null
          attach(attempt + 1)
        }, 300)
      }
      return
    }

    cleanup()
    currentVideo = video
    renderLayout(video)
    syncCC(true)

    const onPlay = () => {
      postBridge({
        type: 'update_item',
        name: 'yt-playpause',
        values: { symbol: 'pause.fill' },
      })
      syncSlider(video, true)
      syncCC(false)
    }
    const onPause = () => {
      postBridge({
        type: 'update_item',
        name: 'yt-playpause',
        values: { symbol: 'play.fill' },
      })
      syncSlider(video, true)
    }
    const onTime = () => syncSlider(video, false)
    const onImmediate = () => {
      syncSlider(video, true)
      syncCC(false)
    }

    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('ended', onPause)
    video.addEventListener('timeupdate', onTime)
    video.addEventListener('loadedmetadata', onImmediate)
    video.addEventListener('durationchange', onImmediate)
    video.addEventListener('seeked', onImmediate)

    let ccObserver = null
    const ccHost =
      document.querySelector('#movie_player .ytp-right-controls') ||
      getCaptionsButton()
    if (ccHost && typeof MutationObserver !== 'undefined') {
      ccObserver = new MutationObserver(() => syncCC(false))
      ccObserver.observe(ccHost, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-pressed', 'style', 'disabled', 'aria-disabled'],
      })
    }

    cleanupFns.push(() => {
      if (ccObserver) ccObserver.disconnect()
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('ended', onPause)
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('loadedmetadata', onImmediate)
      video.removeEventListener('durationchange', onImmediate)
      video.removeEventListener('seeked', onImmediate)
    })
  }

  function isVideoRoute() {
    return (
      window.location.pathname === '/watch' ||
      window.location.pathname.startsWith('/shorts/')
    )
  }

  function syncRoute() {
    if (isVideoRoute()) {
      attach(0)
    } else {
      cleanup()
      postBridge({ type: 'clear_layout' })
    }
  }

  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== window.location.origin) return
    const msg = event.data
    if (!msg || msg.source !== SOURCE_IN || msg.version !== VERSION) return

    if (msg.type === 'ready') {
      syncRoute()
      return
    }

    if (msg.type !== 'action' || !currentVideo) return

    if (msg.target === 'slider' && msg.name === 'yt-slider') {
      const duration = readDuration(currentVideo)
      if (duration && Number.isFinite(msg.value)) {
        const target = duration * Math.min(1, Math.max(0, msg.value))
        const committed = seekPlayer(currentVideo, target)
        syncSlider(currentVideo, true, committed)
      }
      return
    }

    switch (msg.name) {
      case 'yt-playpause':
        togglePlayPause(currentVideo)
        break
      case 'yt-cc': {
        const btn = getCaptionsButton()
        if (btn && getCaptionsState().available) {
          btn.click()
          setTimeout(() => syncCC(true), 120)
        }
        break
      }
      case 'yt-back-10': {
        const committed = seekPlayer(currentVideo, readTime(currentVideo) - 10)
        syncSlider(currentVideo, true, committed)
        break
      }
      case 'yt-fwd-10': {
        const committed = seekPlayer(currentVideo, readTime(currentVideo) + 10)
        syncSlider(currentVideo, true, committed)
        break
      }
    }
  })

  window.addEventListener('yt-navigate-finish', syncRoute)
  window.addEventListener('popstate', syncRoute)

  postBridge({ type: 'ping' })
})()
