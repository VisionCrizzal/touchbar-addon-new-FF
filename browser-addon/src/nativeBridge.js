/**
 * Load native binary and communication to and from it
 */

import { handleGlobalAction } from './globalTouchbar'
import { DEFAULT_SETTINGS } from './settings'
import * as tabManagement from './tabManagement'
import {
  normalizeAllowedDomain,
  validateUserscriptLayout,
  validateUserscriptUpdate,
} from './userscriptSchema'

let nativeConnected = false
let helperInfo = {
  protocolVersion: null,
  platform: null,
  capabilities: null,
}
let currentSettings = { ...DEFAULT_SETTINGS }

export const isNativeConnected = () => nativeConnected

export const getHelperInfo = () => ({ ...helperInfo })

export const updateNativeSettings = newSettings => {
  if (newSettings && typeof newSettings === 'object') {
    currentSettings = { ...DEFAULT_SETTINGS, ...newSettings }
  }
}

function isTabAllowedForUserscript(tab) {
  if (!currentSettings.enableUserscriptBridge) return false
  if (!tab?.url) return false
  try {
    const host = normalizeAllowedDomain(new URL(tab.url).hostname)
    if (!host) return false
    return (
      Array.isArray(currentSettings.userscriptAllowedDomains) &&
      currentSettings.userscriptAllowedDomains.includes(host)
    )
  } catch {
    return false
  }
}

export const loadNativePort = ({ nativePort, settings }) => {
  if (settings) {
    currentSettings = { ...DEFAULT_SETTINGS, ...settings }
  }

  nativePort.onDisconnect.addListener(p => {
    nativeConnected = false
    const reason =
      p?.error?.message || browser.runtime.lastError?.message || 'unknown reason'
    console.log(`Disconnected from native helper: ${reason}`)
  })

  browser.runtime.onMessage.addListener((message, sender) => {
    if (message?.scope === 'typing_assistant' && sender.tab) {
      const frameId = sender.frameId ?? 0
      switch (message.type) {
        case 'typing_focus':
          tabManagement.handleTypingFocus(sender.tab.id, frameId, message.payload)
          break
        case 'typing_context':
          tabManagement.handleTypingContext(sender.tab.id, frameId, message.payload)
          break
        case 'typing_blur':
          tabManagement.handleTypingBlur(sender.tab.id, frameId)
          break
      }
      return
    }

    if (message?.scope === 'userscript_bridge' && sender.tab) {
      if (!isTabAllowedForUserscript(sender.tab)) {
        return
      }

      if (message.type === 'change_layout') {
        const validated = validateUserscriptLayout(message.layout)
        if (!validated.ok) return

        tabManagement.setTabTouchbarLayout(
          sender.tab.id,
          validated.layout,
          false,
          { source: 'userscript' }
        )

        browser.tabs
          .query({ active: true, currentWindow: true })
          .then(tabs => {
            if (
              tabs?.[0]?.id === sender.tab.id ||
              tabManagement.getControlTargetTabId() === sender.tab.id ||
              tabManagement.getControlTargetTabId() === null
            ) {
              tabManagement.refreshTouchbarForActiveTab()
            }
          })
        return
      }

      if (message.type === 'update_item') {
        const validated = validateUserscriptUpdate(message.name, message.values)
        if (!validated.ok) return

        const applied = tabManagement.updateTabTouchbarLayout(
          sender.tab.id,
          validated.name,
          validated.values,
          { source: 'userscript' }
        )
        if (applied && tabManagement.getControlTargetTabId() === sender.tab.id) {
          nativePort.postMessage({
            type: 'update_item',
            name: validated.name,
            values: validated.values,
          })
        }
        return
      }

      if (message.type === 'clear_layout') {
        const cleared = tabManagement.clearUserscriptOverride(sender.tab.id)
        if (cleared) {
          tabManagement.refreshTouchbarForActiveTab()
        }
      }
      return
    }

    if (message.scope != 'native_bridge') return
    if (!sender.tab) return

    if (message.type == 'send_native_message') {
      if (message.nativeMessage.type == 'change_layout') {
        const applied = tabManagement.setTabTouchbarLayout(
          sender.tab.id,
          message.nativeMessage.layout,
          false,
          { source: 'packet' }
        )
        if (!applied) return

        browser.tabs
          .query({ active: true, currentWindow: true })
          .then(tabs => {
            if (
              tabs?.[0]?.id === sender.tab.id ||
              tabManagement.getControlTargetTabId() === sender.tab.id ||
              tabManagement.getControlTargetTabId() === null
            ) {
              tabManagement.refreshTouchbarForActiveTab()
            }
          })
        return
      }

      if (message.nativeMessage.type == 'update_item') {
        const applied = tabManagement.updateTabTouchbarLayout(
          sender.tab.id,
          message.nativeMessage.name,
          message.nativeMessage.values,
          { source: 'packet' }
        )

        if (applied && tabManagement.getControlTargetTabId() === sender.tab.id) {
          nativePort.postMessage(message.nativeMessage)
        }
      }
    }
  })

  nativePort.onMessage.addListener(response => {
    if (response && response.type === 'ping') {
      nativeConnected = true
      helperInfo = {
        protocolVersion:
          typeof response.protocolVersion === 'number'
            ? response.protocolVersion
            : 0,
        platform:
          typeof response.platform === 'string' ? response.platform : 'macos',
        capabilities: Array.isArray(response.capabilities)
          ? response.capabilities.filter(c => typeof c === 'string')
          : null,
      }
      console.log('Native helper ping response:', response)
      return
    }

    if (response?.type === 'typing_action') {
      tabManagement.dispatchTypingAction(response)
      return
    }

    if (response?.type === 'typing_mode') {
      tabManagement.handleTypingModeChanged(response.mode)
      return
    }

    if (response?.name === '__global_toggle_mode') {
      tabManagement.toggleMediaTabsMode()
      return
    }

    if (response?.name === '__global_open_typing') {
      tabManagement.expandTypingBar()
      return
    }

    if (response?.name?.startsWith('__global_')) {
      handleGlobalAction(response)
      return
    }

    const targetTabId = tabManagement.getControlTargetTabId()

    if (targetTabId) {
      const responseScope = tabManagement.isTabUserscriptOverridden(targetTabId)
        ? 'userscript_bridge_response'
        : 'native_bridge_response'
      browser.tabs
        .sendMessage(targetTabId, {
          ...response,
          scope: responseScope,
        })
        .catch(() => {})
    }
  })

  nativePort.postMessage({
    type: 'set_config',
    autoPresent: settings?.autoPresent ?? true,
    replaceNative: settings?.replaceNativeTouchBar ?? true,
    fullWidth: settings?.fullWidthMode ?? false,
    glassStyle: settings?.glassStyle ?? true,
  })
  nativePort.postMessage({ type: 'ping' })
  tabManagement.refreshTouchbarForActiveTab()
}
