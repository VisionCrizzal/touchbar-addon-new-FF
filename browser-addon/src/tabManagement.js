/**
 * Keeps the Touch Bar in sync with Firefox tabs, windows, and global controls
 */

import {
  buildScrubberItemsAsync,
  composeTouchbarLayoutAsync,
} from './globalTouchbar'
import { DEFAULT_SETTINGS } from './settings'

let tabTouchbarLayouts = {}
let userscriptOverrideTabs = new Set()
let activeTouchbarTab = null
let controlTargetTabId = null
let lastMediaTabId = null
let preferTabsView = false
let preferMediaTabId = null
let currentSettings = { ...DEFAULT_SETTINGS }
let activeNativePort = null
let scrubberVisible = false
let scrubberRefreshTimer = null
let refreshGeneration = 0
let typingState = {
  active: false,
  tabId: null,
  frameId: 0,
  collapsed: false,
}

export const isTabUserscriptOverridden = tabId =>
  userscriptOverrideTabs.has(tabId)

export const clearUserscriptOverride = tabId => {
  if (!userscriptOverrideTabs.has(tabId)) return false
  userscriptOverrideTabs.delete(tabId)
  delete tabTouchbarLayouts[tabId]
  if (lastMediaTabId === tabId) {
    lastMediaTabId = null
  }
  return true
}

export const clearAllUserscriptOverrides = () => {
  if (userscriptOverrideTabs.size === 0) return
  for (const tabId of userscriptOverrideTabs) {
    delete tabTouchbarLayouts[tabId]
    if (lastMediaTabId === tabId) {
      lastMediaTabId = null
    }
  }
  userscriptOverrideTabs.clear()
}

export const setTabTouchbarLayout = (
  tabId,
  layout,
  isActive = false,
  { source = 'packet' } = {}
) => {
  if (source === 'packet' && userscriptOverrideTabs.has(tabId)) {
    return false
  }

  if (source === 'userscript') {
    if (layout?.length) {
      userscriptOverrideTabs.add(tabId)
    } else {
      userscriptOverrideTabs.delete(tabId)
    }
  }

  if (layout?.length) {
    tabTouchbarLayouts[tabId] = layout
    lastMediaTabId = tabId
  } else {
    delete tabTouchbarLayouts[tabId]
  }
  if (isActive) {
    activeTouchbarTab = tabId
  }
  return true
}

export const setActiveTouchbarTab = tabId => {
  activeTouchbarTab = tabId
}

export const updateTabTouchbarLayout = (
  tabId,
  name,
  changes,
  { source = 'packet' } = {}
) => {
  if (source === 'packet' && userscriptOverrideTabs.has(tabId)) {
    return false
  }
  if (source === 'userscript' && !userscriptOverrideTabs.has(tabId)) {
    return false
  }

  const layout = tabTouchbarLayouts[tabId]
  if (!layout) return false

  const itemIndex = layout.findIndex(x => x.name == name)
  if (itemIndex === -1) return false

  Object.assign(layout[itemIndex], changes)
  return true
}

export const getActiveTouchbarTab = () => activeTouchbarTab

export const getControlTargetTabId = () => controlTargetTabId

export const getActiveTabStatus = () => {
  const hasSiteLayout = Boolean(controlTargetTabId)
  const isUserscript = Boolean(
    controlTargetTabId && userscriptOverrideTabs.has(controlTargetTabId)
  )

  let activeLayoutType = 'Global Firefox Bar'
  if (hasSiteLayout) {
    const label = isUserscript ? 'Userscript' : 'Site Packet'
    activeLayoutType = currentSettings.mergeNavWithPackets
      ? `${label} + Nav`
      : label
  }

  return {
    tabId: activeTouchbarTab,
    hasSiteLayout,
    isUserscript,
    activeLayoutType,
  }
}

function findBackgroundMediaTab(activeTabId, windowTabs) {
  const audibleMatch = windowTabs.find(
    t =>
      t.id !== activeTabId &&
      t.audible &&
      tabTouchbarLayouts[t.id]?.length
  )
  if (audibleMatch) return audibleMatch

  if (lastMediaTabId && lastMediaTabId !== activeTabId) {
    const recentMatch = windowTabs.find(
      t => t.id === lastMediaTabId && tabTouchbarLayouts[t.id]?.length
    )
    if (recentMatch) return recentMatch
  }

  return (
    windowTabs.find(
      t => t.id !== activeTabId && tabTouchbarLayouts[t.id]?.length
    ) || null
  )
}

function clearTypingState({ notifyNative = true, refresh = false } = {}) {
  const wasActive = typingState.active
  const wasCollapsed = typingState.collapsed
  typingState = {
    active: false,
    tabId: null,
    frameId: 0,
    collapsed: false,
  }
  if (notifyNative && wasActive && activeNativePort) {
    activeNativePort.postMessage({ type: 'typing_blur' })
  }
  if (refresh && wasCollapsed) {
    refreshTouchbarForActiveTab()
  }
}

export async function handleTypingFocus(tabId, frameId = 0, payload = {}) {
  if (!currentSettings.enableTypingSuggestions || !activeNativePort || !tabId) {
    return
  }

  if (activeTouchbarTab !== tabId) {
    if (activeTouchbarTab !== null) return
    const [activeTab] = await browser.tabs
      .query({ active: true, currentWindow: true })
      .catch(() => [])
    if (!activeTab || activeTab.id !== tabId) return
    activeTouchbarTab = activeTab.id
  }

  const wasCollapsed = typingState.collapsed
  typingState = {
    active: true,
    tabId,
    frameId,
    collapsed: false,
  }

  if (wasCollapsed) {
    refreshTouchbarForActiveTab()
  }

  activeNativePort.postMessage({
    type: 'typing_focus',
    textBeforeCursor: payload.textBeforeCursor || '',
    currentWord: payload.currentWord || '',
    languageHint: payload.languageHint || '',
  })
}

export function handleTypingContext(tabId, frameId = 0, payload = {}) {
  if (!currentSettings.enableTypingSuggestions || !activeNativePort) return
  if (
    !typingState.active ||
    typingState.tabId !== tabId ||
    typingState.frameId !== frameId
  ) {
    return
  }

  activeNativePort.postMessage({
    type: 'typing_context',
    textBeforeCursor: payload.textBeforeCursor || '',
    currentWord: payload.currentWord || '',
    languageHint: payload.languageHint || '',
  })
}

export function handleTypingBlur(tabId, frameId = 0) {
  if (
    !typingState.active ||
    typingState.tabId !== tabId ||
    typingState.frameId !== frameId
  ) {
    return
  }
  clearTypingState({ notifyNative: true, refresh: true })
}

export function handleTypingModeChanged(mode) {
  if (mode === 'collapsed') {
    if (typingState.active && !typingState.collapsed) {
      typingState.collapsed = true
      refreshTouchbarForActiveTab()
    }
    return
  }

  if (mode === 'candidates' || mode === 'emoji') {
    if (typingState.active && typingState.collapsed) {
      typingState.collapsed = false
      refreshTouchbarForActiveTab()
    }
    return
  }

  if (mode === 'closed') {
    clearTypingState({ notifyNative: false, refresh: true })
  }
}

export function expandTypingBar() {
  if (
    !currentSettings.enableTypingSuggestions ||
    !activeNativePort ||
    !typingState.active
  ) {
    return
  }

  typingState.collapsed = false
  activeNativePort.postMessage({ type: 'typing_expand' })
  refreshTouchbarForActiveTab()
}

export function dispatchTypingAction(action) {
  if (
    !currentSettings.enableTypingSuggestions ||
    !typingState.active ||
    !typingState.tabId
  ) {
    return
  }

  browser.tabs
    .sendMessage(
      typingState.tabId,
      {
        scope: 'typing_assistant_action',
        action: action.action,
        text: action.text,
        replaceLength: action.replaceLength || 0,
      },
      { frameId: typingState.frameId || 0 }
    )
    .catch(() => {})
}

function clearAllTouchbarLayouts() {
  clearTypingState({ notifyNative: true, refresh: false })
  tabTouchbarLayouts = {}
  userscriptOverrideTabs.clear()
  activeTouchbarTab = null
  controlTargetTabId = null
  lastMediaTabId = null
  preferTabsView = false
  preferMediaTabId = null
  scrubberVisible = false

  if (activeNativePort) {
    activeNativePort.postMessage({
      type: 'change_layout',
      layout: [],
    })
  }
}

export async function refreshTouchbarForActiveTab() {
  if (!activeNativePort) return
  const generation = ++refreshGeneration

  try {
    const [activeTab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    })

    if (generation !== refreshGeneration) return

    if (!activeTab) {
      const openWindows = await browser.windows
        .getAll({ windowTypes: ['normal', 'popup'] })
        .catch(() => [])
      if (generation !== refreshGeneration) return
      if (openWindows.length === 0) {
        clearAllTouchbarLayouts()
      } else {
        scrubberVisible = false
        controlTargetTabId = null
        activeNativePort.postMessage({ type: 'dismiss_touchbar' })
      }
      return
    }

    activeTouchbarTab = activeTab.id

    const windowTabs = await browser.tabs.query({ windowId: activeTab.windowId })
    if (generation !== refreshGeneration) return

    const activeSiteLayout = tabTouchbarLayouts[activeTab.id]?.length
      ? tabTouchbarLayouts[activeTab.id]
      : null
    const bgMediaTab = !activeSiteLayout
      ? findBackgroundMediaTab(activeTab.id, windowTabs)
      : null

    let siteLayout = null
    let modeToggle = null

    if (activeSiteLayout) {
      if (currentSettings.showTabScrubber && preferTabsView) {
        siteLayout = null
        modeToggle = 'to_media'
        controlTargetTabId = null
      } else {
        siteLayout = activeSiteLayout
        modeToggle = currentSettings.showTabScrubber ? 'to_tabs' : null
        controlTargetTabId = activeTab.id
      }
    } else if (bgMediaTab) {
      if (preferMediaTabId === bgMediaTab.id) {
        siteLayout = tabTouchbarLayouts[bgMediaTab.id]
        modeToggle = currentSettings.showTabScrubber ? 'to_tabs' : null
        controlTargetTabId = bgMediaTab.id
      } else {
        siteLayout = null
        modeToggle = 'to_media'
        controlTargetTabId = null
      }
    } else {
      preferMediaTabId = null
      siteLayout = null
      modeToggle = null
      controlTargetTabId = null
    }

    const layout = await composeTouchbarLayoutAsync({
      siteLayout,
      activeTab,
      windowTabs,
      settings: currentSettings,
      modeToggle,
      showTypingReopen: Boolean(
        currentSettings.enableTypingSuggestions &&
          typingState.active &&
          typingState.collapsed &&
          typingState.tabId === activeTab.id
      ),
      onFaviconsLoaded: () => refreshScrubberOnly(),
    })

    if (generation !== refreshGeneration) return

    scrubberVisible = layout.some(item => item.type === 'scrubber')

    if (layout.length > 0) {
      activeNativePort.postMessage({
        type: 'change_layout',
        layout,
      })
    } else {
      activeNativePort.postMessage({
        type: 'dismiss_touchbar',
      })
    }
  } catch (err) {
    console.warn('Failed to refresh touchbar for active tab:', err)
  }
}

export async function toggleMediaTabsMode() {
  try {
    const [activeTab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    })
    if (!activeTab) return

    if (tabTouchbarLayouts[activeTab.id]?.length) {
      preferTabsView = !preferTabsView
    } else {
      const windowTabs = await browser.tabs.query({
        windowId: activeTab.windowId,
      })
      const bgMediaTab = findBackgroundMediaTab(activeTab.id, windowTabs)
      if (bgMediaTab) {
        preferMediaTabId =
          preferMediaTabId === bgMediaTab.id ? null : bgMediaTab.id
      } else {
        preferMediaTabId = null
      }
    }

    await refreshTouchbarForActiveTab()
  } catch (err) {
    console.warn('Failed to toggle media/tabs mode:', err)
  }
}

export function refreshScrubberOnly() {
  if (!activeNativePort || !scrubberVisible || !currentSettings.showTabScrubber) {
    return
  }

  if (scrubberRefreshTimer !== null) {
    clearTimeout(scrubberRefreshTimer)
  }

  scrubberRefreshTimer = setTimeout(async () => {
    scrubberRefreshTimer = null
    if (!activeNativePort || !scrubberVisible || !currentSettings.showTabScrubber) {
      return
    }

    try {
      const [activeTab] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      })
      if (!activeTab || controlTargetTabId !== null) {
        return
      }

      const windowTabs = await browser.tabs.query({ windowId: activeTab.windowId })
      const { items, selectedIndex } = await buildScrubberItemsAsync(
        windowTabs,
        () => refreshScrubberOnly()
      )

      if (!scrubberVisible || controlTargetTabId !== null) return

      activeNativePort.postMessage({
        type: 'update_item',
        name: '__global_tabs',
        values: {
          items,
          selectedIndex,
        },
      })
    } catch (err) {
      console.warn('Failed to refresh tab scrubber:', err)
    }
  }, 80)
}

export async function updateSettings(newSettings) {
  currentSettings = { ...newSettings }
  if (!currentSettings.enableTypingSuggestions && typingState.active) {
    clearTypingState({ notifyNative: true, refresh: false })
  }
  if (!currentSettings.enableUserscriptBridge) {
    clearAllUserscriptOverrides()
  }
  if (activeNativePort) {
    activeNativePort.postMessage({
      type: 'set_config',
      autoPresent: currentSettings.autoPresent,
      replaceNative: currentSettings.replaceNativeTouchBar,
      fullWidth: currentSettings.fullWidthMode,
      glassStyle: currentSettings.glassStyle,
    })
  }
  await refreshTouchbarForActiveTab()
}

export const loadTabManagement = ({ nativePort, settings }) => {
  activeNativePort = nativePort
  if (settings) {
    currentSettings = { ...settings }
  }

  browser.tabs.onRemoved.addListener(tabId => {
    delete tabTouchbarLayouts[tabId]
    userscriptOverrideTabs.delete(tabId)
    if (typingState.active && typingState.tabId === tabId) {
      clearTypingState({ notifyNative: true, refresh: false })
    }
    if (activeTouchbarTab === tabId) {
      activeTouchbarTab = null
    }
    if (lastMediaTabId === tabId) {
      lastMediaTabId = null
    }
    if (preferMediaTabId === tabId || controlTargetTabId === tabId) {
      preferMediaTabId = null
      refreshTouchbarForActiveTab()
    } else {
      refreshScrubberOnly()
    }
  })

  browser.tabs.onActivated.addListener(() => {
    clearTypingState({ notifyNative: true, refresh: false })
    preferTabsView = false
    preferMediaTabId = null
    refreshTouchbarForActiveTab()
  })

  browser.windows.onRemoved.addListener(async () => {
    const openWindows = await browser.windows
      .getAll({ windowTypes: ['normal', 'popup'] })
      .catch(() => [])
    if (openWindows.length === 0) {
      clearAllTouchbarLayouts()
    } else {
      refreshTouchbarForActiveTab()
    }
  })

  browser.windows.onFocusChanged.addListener(() => {
    clearTypingState({ notifyNative: true, refresh: false })
    refreshTouchbarForActiveTab()
  })

  browser.tabs.onCreated.addListener(() => refreshScrubberOnly())
  browser.tabs.onMoved.addListener(() => refreshScrubberOnly())
  browser.tabs.onAttached.addListener(() => refreshScrubberOnly())
  browser.tabs.onDetached.addListener(() => refreshScrubberOnly())

  // Sync URL host changes, navigation icons, mute badge, audible media state, favicons, and scrubber titles
  browser.tabs.onUpdated.addListener(async (tabId, changes, tab) => {
    if (changes.url) {
      const oldUrl = await browser.sessions.getTabValue(tabId, 'configured_url')

      if (oldUrl) {
        try {
          const oldHost = new URL(oldUrl).host
          const newHost = new URL(changes.url).host

          if (oldHost !== newHost) {
            delete tabTouchbarLayouts[tabId]
            userscriptOverrideTabs.delete(tabId)
            if (lastMediaTabId === tabId) {
              lastMediaTabId = null
            }
            if (controlTargetTabId === tabId) {
              preferMediaTabId = null
            }
            if (
              tab.active ||
              activeTouchbarTab === tabId ||
              controlTargetTabId === tabId
            ) {
              await refreshTouchbarForActiveTab()
            }
          }
        } catch (err) {
          console.warn('Invalid URL comparison on tab update', err)
        }
      }

      browser.tabs
        .sendMessage(tabId, {
          scope: 'native_bridge_response',
          type: 'tab_url_changed',
          url: changes.url,
        })
        .catch(() => {})

      browser.sessions.setTabValue(tabId, 'configured_url', changes.url)
    }

    if (changes.status && tab.active && currentSettings.showNavigation) {
      nativePort.postMessage({
        type: 'update_item',
        name: '__global_reload',
        values: {
          symbol: changes.status === 'loading' ? 'xmark' : 'arrow.clockwise',
        },
      })
    }

    if (changes.mutedInfo && tab.active && currentSettings.showMuteTab) {
      const muted = Boolean(tab.mutedInfo?.muted)
      nativePort.postMessage({
        type: 'update_item',
        name: '__global_mute_tab',
        values: {
          symbol: muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill',
          bezelColor: muted ? '#c0392b' : '',
        },
      })
    }

    if (
      changes.audible !== undefined &&
      !tab.active &&
      tabTouchbarLayouts[tabId]?.length
    ) {
      await refreshTouchbarForActiveTab()
      return
    }

    if (
      (changes.title ||
        changes.favIconUrl ||
        changes.audible ||
        changes.mutedInfo ||
        changes.pinned) &&
      scrubberVisible
    ) {
      refreshScrubberOnly()
    }
  })
}
