import { normalizeAllowedDomain } from '../../userscriptSchema'
import { el } from '../dom'

const SETTING_OPTIONS = [
  {
    key: 'glassStyle',
    title: 'Dark Glass Touch Bar',
    description: 'Translucent glass buttons, specular rims, and spring animations',
    capability: 'glass_style',
  },
  {
    key: 'replaceNativeTouchBar',
    title: 'Replace Firefox Touch Bar',
    description: 'Hide Firefox default bar and extra Control Strip icon',
    capability: 'replace_native',
  },
  {
    key: 'fullWidthMode',
    title: 'Full-width Touch Bar',
    description: 'Also cover macOS Control Strip for maximum width',
    capability: 'full_width',
  },
  {
    key: 'showNavigation',
    title: 'Navigation buttons',
    description: 'Compact Back / Forward segment and Reload button',
  },
  {
    key: 'showTabScrubber',
    title: 'Open tabs scrubber (Edge style)',
    description: 'Scrollable tab switcher with favicons and audio badges',
    capability: 'tabs',
  },
  {
    key: 'showNewTab',
    title: 'New Tab button',
    description: 'Compact + button on the right side',
  },
  {
    key: 'showExtraTabActions',
    title: 'Close & Reopen Tab buttons',
    description: 'Add Close (×) and Reopen Closed Tab buttons',
  },
  {
    key: 'showMuteTab',
    title: 'Mute tab button',
    description: 'Toggle mute/unmute on the active tab',
  },
  {
    key: 'mergeNavWithPackets',
    title: 'Keep navigation on site packets',
    description:
      'Keep Back/Forward/Reload on the left of YouTube & media controls',
  },
  {
    key: 'autoPresent',
    title: 'Auto-show Touch Bar',
    description: 'Automatically show Touch Bar when switching to Firefox',
  },
  {
    key: 'enableGenericMedia',
    title: 'HTML5 Media controls',
    description: 'Auto-detect playing video/audio on other websites',
    capability: 'media',
  },
  {
    key: 'enableTypingSuggestions',
    title: 'Typing suggestions & Emoji bar',
    description: 'Show word predictions and Emoji picker on web text fields',
    capability: 'typing',
  },
  {
    key: 'enableUserscriptBridge',
    title: 'Userscript JSON Bridge (Violentmonkey)',
    description:
      'Opt-in data-only postMessage bridge for custom site Touch Bar layouts on allowlisted domains',
  },
]

function isOptionSupported(opt, capabilities) {
  if (!opt.capability) return true
  if (!Array.isArray(capabilities)) return true
  return capabilities.includes(opt.capability)
}

function renderDomainAllowlist({
  allowedDomains,
  activeTabHostname,
  saving,
  onUpdateAllowedDomains,
}) {
  const domains = Array.isArray(allowedDomains) ? allowedDomains : []
  const inputEl = el('input', {
    className: 'domain-input',
    type: 'text',
    placeholder: 'e.g. www.youtube.com',
    disabled: saving,
    'aria-label': 'Allowed domain hostname',
  })
  const errorEl = el('div', { className: 'domain-error' })

  const addDomain = rawValue => {
    const normalized = normalizeAllowedDomain(rawValue)
    if (!normalized) {
      errorEl.textContent = 'Enter a valid hostname (e.g. www.youtube.com).'
      return
    }
    if (domains.includes(normalized)) {
      errorEl.textContent = `${normalized} is already allowed.`
      return
    }
    errorEl.textContent = ''
    inputEl.value = ''
    onUpdateAllowedDomains([...domains, normalized])
  }

  const formRow = el('div', { className: 'domain-input-row' }, [
    inputEl,
    el('button', {
      className: 'domain-action-btn',
      type: 'button',
      text: 'Add',
      disabled: saving,
      onClick: () => addDomain(inputEl.value),
    }),
  ])

  inputEl.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault()
      addDomain(inputEl.value)
    }
  })

  const children = [
    el('div', { className: 'domain-header' }, [
      el('span', { className: 'domain-title', text: 'Allowed domains' }),
      el('span', {
        className: 'domain-hint',
        text: 'Bridge stays inactive everywhere else',
      }),
    ]),
  ]

  if (activeTabHostname && !domains.includes(activeTabHostname)) {
    children.push(
      el('button', {
        className: 'domain-quick-btn',
        type: 'button',
        text: `+ Allow current site (${activeTabHostname})`,
        disabled: saving,
        onClick: () => addDomain(activeTabHostname),
      })
    )
  }

  children.push(formRow, errorEl)

  if (domains.length === 0) {
    children.push(
      el('div', {
        className: 'domain-empty',
        text: 'No domains allowed yet. Add a hostname to enable Violentmonkey userscripts.',
      })
    )
  } else {
    children.push(
      el(
        'div',
        { className: 'domain-list' },
        domains.map(host =>
          el('div', { className: 'domain-chip' }, [
            el('span', { className: 'domain-chip-host', text: host }),
            el('button', {
              className: 'domain-chip-remove',
              type: 'button',
              text: '×',
              disabled: saving,
              'aria-label': `Remove ${host}`,
              onClick: () =>
                onUpdateAllowedDomains(domains.filter(item => item !== host)),
            }),
          ])
        )
      )
    )
  }

  return el('div', { className: 'domain-allowlist-panel' }, children)
}

export function renderSettings({
  settings,
  status,
  saving,
  onToggle,
  onUpdateAllowedDomains,
}) {
  const capabilities = status?.helperInfo?.capabilities || null
  const visibleOptions = SETTING_OPTIONS.filter(opt =>
    isOptionSupported(opt, capabilities)
  )

  const rows = visibleOptions.map(opt =>
    el('label', { className: 'setting-row' }, [
      el('div', { className: 'setting-text' }, [
        el('span', { className: 'setting-title', text: opt.title }),
        el('span', { className: 'setting-description', text: opt.description }),
      ]),
      el('span', { className: 'switch' }, [
        el('input', {
          className: 'sr-only',
          type: 'checkbox',
          'data-setting-key': opt.key,
          checked: Boolean(settings?.[opt.key]),
          disabled: saving,
          onChange: event => onToggle(opt.key, event.currentTarget),
        }),
        el('span', { className: 'switch-track', 'aria-hidden': 'true' }, [
          el('span', { className: 'switch-thumb' }),
        ]),
      ]),
    ])
  )

  if (settings?.enableUserscriptBridge) {
    rows.push(
      renderDomainAllowlist({
        allowedDomains: settings.userscriptAllowedDomains,
        activeTabHostname: status?.activeTabHostname || null,
        saving,
        onUpdateAllowedDomains,
      })
    )
  }

  return el('section', { className: 'glass-card settings-container' }, rows)
}
