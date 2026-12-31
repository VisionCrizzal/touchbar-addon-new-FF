# Touchbar Addon for Firefox — Native Messaging & Userscript Protocol (`v1`)

This document specifies the JSON contract shared between the Firefox WebExtension ([`browser-addon/`](./browser-addon)) and platform native helpers (currently macOS Swift [`touchbar-browser-helper/`](./touchbar-browser-helper), and future Linux Rust DRM helpers), plus the Opt-in Userscript JSON Bridge.

---

## 1. Native Messaging Transport

- **Host name**: `touchbar_browser_helper`
- **Gecko Extension ID**: `touchbar-addon-new-ff@visioncrizzal.github.com`
- **Framing**: Standard Mozilla WebExtension stdio Native Messaging — each UTF-8 JSON message is prefixed by a **4-byte unsigned 32-bit little-endian integer** indicating byte length.
- **Manifest location**:
  - **macOS**: `~/Library/Application Support/Mozilla/NativeMessagingHosts/touchbar_browser_helper.json`
  - **Linux**: `~/.mozilla/native-messaging-hosts/touchbar_browser_helper.json`

---

## 2. Extension → Helper Messages (9 Inbound Types)

| `type` | Payload Fields | Purpose |
| --- | --- | --- |
| `ping` | *(none)* | Health check & capability handshake. |
| `set_config` | `autoPresent?: bool`, `replaceNative?: bool`, `fullWidth?: bool`, `glassStyle?: bool` | Applies visual & presentation settings. |
| `change_layout` | `layout: ComponentSpec[]` | Replaces or reconciles in-place the current Touch Bar layout. |
| `update_item` | `name: string`, `values: ComponentUpdateValues` | Updates an existing component's label, symbol, colors, enabled state, value, duration, or scrubber items without rebuilding the strip. |
| `dismiss_touchbar` | *(none)* | Explicitly hides the Touch Bar overlay (e.g., all browser controls disabled or no active window). |
| `typing_focus` | `textBeforeCursor?: string`, `currentWord?: string`, `languageHint?: string` | Enters typing prediction mode when a non-sensitive web text input gains focus. |
| `typing_context` | `textBeforeCursor?: string`, `currentWord?: string`, `languageHint?: string` | Updates word/emoji prediction candidates while typing. |
| `typing_blur` | *(none)* | Exits typing prediction mode back to the browser bar. |
| `typing_expand` | `emojiOnly?: bool`, `textBeforeCursor?: string`, `currentWord?: string`, `languageHint?: string` | Reopens the collapsed typing bar or jumps straight into the Emoji Picker. |

---

## 3. Helper → Extension Messages (6 Outbound Types)

| `type` | Payload Fields | Purpose |
| --- | --- | --- |
| `ping` | `success: true`, `value: "pong"`, `protocolVersion: 1`, `platform: "macos" \| "linux"`, `capabilities: string[]` | Handshake response. Older helpers omitting `protocolVersion`/`capabilities` remain backward-compatible. |
| `action` (`button` / `segmented`) | `target: "button"`, `name: string` | User tapped a button or segment. Names prefixed with `__global_` route to browser-level actions; all other names route to the active tab packet or Userscript bridge. |
| `action` (`slider`) | `target: "slider"`, `name: string`, `value: number` (`0.0..1.0`) | User finished scrubbing (including edge-clamped `0.0` / `1.0` commits). |
| `action` (`scrubber`) | `target: "scrubber"`, `name: string`, `index: number`, `itemId: string` | User selected a tab in the open-tabs scrubber. |
| `typing_action` | `action: "replace_word" \| "insert_emoji"`, `text: string`, `replaceLength: number` | Inserts a predicted word or emoji into the focused web field. |
| `typing_mode` | `mode: "collapsed" \| "emoji" \| "candidates" \| "closed"` | Synchronizes the Touch Bar typing bar state with the extension (e.g., showing the reopen `face.smiling` icon when collapsed). |
| `error` | `success: false`, `message: string` | Reports malformed JSON or unknown message types. |

### Capabilities Identifiers (`pong.capabilities`)
- `tabs`: Open-tabs scrubber (`NSScrubber` / Linux scrollable tab strip)
- `media`: Media scrub slider & playback buttons
- `typing`: Local EN/VI word prediction bar
- `emoji`: Offline multi-category Emoji Picker
- `replace_native`: macOS native Firefox Touch Bar replacement (`DFRFoundation`)
- `full_width`: macOS Control Strip full-width coverage
- `glass_style`: Dark Glass vs Classic flat styling toggle

---

## 4. Component Specifications (7 Types)

| `type` | Key Fields | Notes |
| --- | --- | --- |
| `button` | `name`, `label?`, `symbol?`, `icon?`, `color?`, `bezelColor?`, `enabled?`, `width?` | Passing `bezelColor: ""` in `update_item` clears a tinted bezel back to default. |
| `slider` | `name`, `label?`, `value` (`0..1`), `duration?` (seconds), `color?` | When `duration > 0` is provided, the helper renders live 60fps timestamp previews while dragging and commits clamped `0.0`/`1.0` values at both edges. |
| `label` | `name`, `label`, `color?` | Static text item. |
| `spacer` | `name`, `size?: "small" \| "large" \| "flexible"` | Fixed or flexible spacing. |
| `scrubber` | `name`, `items: ScrubberItemSpec[]`, `selectedIndex?` | Used for `__global_tabs` (`{ id, label, symbol?, favicon?, active? }`). |
| `popover` | `name`, `label?`, `symbol?`, `bezelColor?`, `popoverItems: ComponentSpec[]` | Expandable sub-bar. |
| `segmented` | `name`, `segments: SegmentSpec[]` | Grouped compact buttons (`{ name, label?, symbol?, enabled?, width? }`). |

---

## 5. Standardized Semantic Symbols (`symbol`, 21 Icons)

macOS resolves these natively via **SF Symbols**; future Linux helpers map the exact same identifiers to bundled SVG vector icons:

`chevron.left`, `chevron.right`, `arrow.clockwise`, `xmark`, `plus`, `arrow.uturn.backward`, `speaker.wave.2.fill`, `speaker.slash.fill`, `pin.fill`, `rectangle.stack`, `play.rectangle`, `play.rectangle.fill`, `face.smiling`, `house`, `play.fill`, `pause.fill`, `gobackward.10`, `goforward.10`, `globe`, `captions.bubble`, `captions.bubble.fill`.

---

## 6. Opt-in Userscript JSON Bridge (`v1`, Violentmonkey / Tampermonkey)

- **Default state**: **OFF** (`enableUserscriptBridge: false`, `userscriptAllowedDomains: []`).
- **Transport**: Same-origin `window.postMessage` (`event.source === window`, `event.origin === window.location.origin`) — data-only JSON, **zero `eval`**, **zero `userScripts` API**.
- **Page → Extension** (`source: "touchbar-userscript"`, `version: 1`):
  - `{ source: "touchbar-userscript", version: 1, type: "ping" }`
  - `{ source: "touchbar-userscript", version: 1, type: "change_layout", layout: [...] }`
  - `{ source: "touchbar-userscript", version: 1, type: "update_item", name: "...", values: { ... } }`
  - `{ source: "touchbar-userscript", version: 1, type: "clear_layout" }`
- **Extension → Page** (`source: "touchbar-addon"`, `version: 1`):
  - `{ source: "touchbar-addon", version: 1, type: "ready" }`
  - `{ source: "touchbar-addon", version: 1, type: "action", target: "button" | "slider", name: "...", value?: number }`
  - `{ source: "touchbar-addon", version: 1, type: "error", message: "..." }`
- **Security & Isolation Bounds** (enforced in both `userscriptBridge.js` and background `nativeBridge.js`):
  - Allowed types: `button`, `slider`, `label`, `spacer`, `segmented`, `popover` (no `scrubber`, no nested popovers).
  - Max `12` top-level items, max `8` popover items, max `4` segments, `label` ≤ `40` chars, `width` in `24..280`, hex colors `#RRGGBB`, symbols strictly whitelisted to the 21 standard symbols above.
  - Component names must match `^[a-zA-Z0-9._-]{1,64}$` and **cannot start with `__global_`** (cannot trigger tab closing, opening, or settings changes).
  - When a Userscript sends `change_layout` on an allowlisted tab, that tab enters `userscriptOverride` mode so built-in site packets do not overwrite it until `clear_layout` or host navigation.
- See ready-to-install examples in [`examples/userscripts/`](./examples/userscripts/).
