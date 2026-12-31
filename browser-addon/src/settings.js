import { sanitizeAllowedDomains } from './userscriptSchema'

export const SETTINGS_VERSION = 2

export const DEFAULT_SETTINGS = {
  settingsVersion: SETTINGS_VERSION,
  replaceNativeTouchBar: true,
  fullWidthMode: false,
  glassStyle: true,
  showNavigation: true,
  showTabScrubber: true,
  showNewTab: true,
  showExtraTabActions: false,
  showMuteTab: false,
  mergeNavWithPackets: true,
  autoPresent: true,
  enableGenericMedia: true,
  enableTypingSuggestions: true,
  enableUserscriptBridge: false,
  userscriptAllowedDomains: [],
}

function normalizeSettings(raw) {
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    enableUserscriptBridge: Boolean(raw?.enableUserscriptBridge),
    userscriptAllowedDomains: sanitizeAllowedDomains(
      raw?.userscriptAllowedDomains
    ),
    settingsVersion: SETTINGS_VERSION,
  }
}

export async function loadSettings() {
  try {
    const stored = await browser.storage.local.get('settings')
    const saved = stored?.settings

    if (!saved || (saved.settingsVersion || 1) < SETTINGS_VERSION) {
      const defaults = normalizeSettings(DEFAULT_SETTINGS)
      await browser.storage.local.set({ settings: defaults })
      return defaults
    }

    return normalizeSettings(saved)
  } catch (err) {
    console.warn('Failed to load settings, using defaults:', err)
    return normalizeSettings(DEFAULT_SETTINGS)
  }
}

export async function saveSettings(partial) {
  const current = await loadSettings()
  const updated = normalizeSettings({
    ...current,
    ...partial,
  })
  await browser.storage.local.set({ settings: updated })
  return updated
}
