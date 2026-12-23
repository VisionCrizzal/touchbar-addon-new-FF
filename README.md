# Touchbar Addon for Firefox (`touchbar-addon-new-FF`)

Native macOS Touch Bar controls for **Mozilla Firefox**.

Forked from [`viktorstrate/native-touchbar-addon`](https://github.com/viktorstrate/native-touchbar-addon) under **GPL-3.0**.

---

## Features

- **Seamless Native Touch Bar Replacement**: Replaces Firefox's default Touch Bar cleanly without an extra `(×)` close box or Control Strip globe icon (with optional Full-width mode in Settings).
- **Dark Glass Touch Bar UI & Spring Motion**: Custom `CALayer` dark glass buttons with specular rim highlights, continuous squircle corners, interruptible `CASpringAnimation` touch swell, and smoothly sliding tab selection pill (with Classic macOS fallback toggle).
- **Microsoft Edge-Style Tab Scrubber**: Compact navigation (`< | >` segmented history + `↻` reload), real tab favicons rendered in `NSScrubber`, smart compact tiles when `>= 5` tabs are open, audio/mute/pin badges, and `+` New Tab.
- **Media ↔ Tabs Switch Button**: 1-tap toggle between active/background playing media (YouTube, HTML5 media) and the Open Tabs scrubber without losing playback progress.
- **Smart Auto-Show & Auto-Dismiss**: Automatically shows the Touch Bar when Firefox is active with an open window, and automatically hides it when switching apps, hiding (`Cmd+H`), or closing all Firefox windows (`×` / `Cmd+W`) without `Cmd+Q`.
- **YouTube & Generic HTML5 Media**: Compact Play/Pause, `-10s` / `+10s` seek buttons, and progress scrubber on YouTube (`/watch` and `/shorts/`) plus automatic HTML5 `<video>` / `<audio>` detection on other sites.
- **GitHub Quick Navigation**: Supports both GitHub general routes (`Home`, `Pull requests`, `Issues`, `Marketplace`, `Explore`) and repository/issue `UnderlineNav` tabs (`Code`, `Issues`, `Pull requests`, ...) with a compact Home (`house`) shortcut and Turbo/SPA route tracking.
- **Native Typing Suggestions (EN/VI) & Expanded Emoji Picker**: When focusing a web text input (`<input>`, `<textarea>`, `[contenteditable]`, and Shadow DOM fields — strictly ignoring passwords, OTPs, and credit-card fields), shows bilingual EN/VI word predictions & emoji matches (`NLLanguageRecognizer` + `NSSpellChecker`) alongside a full 9-category scrollable macOS Emoji Picker (`EmojiFoundation`) with Frequently Used recents, 1-tap collapse (`>`), reopen (`😀`), and a Settings toggle.
- **Customizable Popup Settings**: Click the Touch Bar toolbar icon in Firefox to verify **Helper Connected** status and customize controls.

---

## Installation (macOS)

> **Requirements:** A Mac with hardware Touch Bar support running macOS 13+ (tested on macOS 15.7.4 `x86_64`) and **Mozilla Firefox 142+**.

Because Firefox WebExtensions cannot draw directly to Apple's Touch Bar hardware, installation requires **both** the Firefox extension and the local companion helper (`touchbar-browser-helper`).

### 1. Install the macOS Companion Helper

#### Option A — Prebuilt Binary (Intel `x86_64` Touch Bar Macs, no Xcode/Node needed)

1. Download `touchbar-browser-helper-macos-x86_64.tar.gz` from the [**Latest GitHub Release**](https://github.com/VisionCrizzal/touchbar-addon-new-FF/releases/latest).
2. Extract and run the installer in Terminal:
   ```sh
   tar -xzf touchbar-browser-helper-macos-x86_64.tar.gz
   cd touchbar-browser-helper-macos-x86_64
   ./install.sh
   ```
   *(Installs the binary into `~/Library/Application Support/touchbar-browser-helper/` and registers `~/Library/Application Support/Mozilla/NativeMessagingHosts/touchbar_browser_helper.json`.)*

#### Option B — Build Locally from Source (Intel `x86_64` or Apple Silicon M1/M2 Touch Bar Macs)

Requires **Xcode Command Line Tools** (`xcode-select --install`) — full `Xcode.app` is **not** required:

```sh
git clone https://github.com/VisionCrizzal/touchbar-addon-new-FF.git
cd touchbar-addon-new-FF
./scripts/install-native-host.sh
```

### 2. Install the Firefox Extension

- **Prebuilt Mozilla-Signed `.xpi` (Recommended):**
  1. Download `1a0a89ff671a48619ba1-0.2.5.xpi` (or the latest `.xpi`) from the [**Latest GitHub Release**](https://github.com/VisionCrizzal/touchbar-addon-new-FF/releases/latest).
  2. In Firefox, open `about:addons` → click the gear icon (**⚙**) → **Install Add-on From File…** → select the `.xpi` file *(or drag & drop it directly into Firefox)* and click **Add**.
  *(Signed by Mozilla via the AMO Unlisted channel, so it installs permanently in standard Firefox without needing `about:debugging`.)*
- **Or load a local development build** (see [Building from Source](#building-from-source) below).

After installing both parts, **quit Firefox completely (`Cmd+Q`) once and reopen it**, then click the Touch Bar icon in the Firefox toolbar to confirm status reads **`Helper Connected`**.

### Uninstall Companion Helper

Run `./uninstall.sh` from the extracted release archive, or remove the installed helper files:

```sh
rm -rf "$HOME/Library/Application Support/touchbar-browser-helper" \
  "$HOME/Library/Application Support/Mozilla/NativeMessagingHosts/touchbar_browser_helper.json"
```

---

## How It Works & Privacy

1. **Native Helper (`touchbar-browser-helper/`)**: A SwiftPM CLI executable (`AppKit` + `DFRFoundation` + `NaturalLanguage`) launched on demand by Firefox over stdio [Native Messaging](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_messaging).
2. **Firefox Extension (`browser-addon/`)**: A Manifest V2 WebExtension (zero runtime npm dependencies, unminified `esbuild` output for review transparency) using declarative `content_scripts`, `browser.contentScripts.register()`, and a plain-DOM settings popup.

Zero analytics, zero telemetry, zero remote network calls — see [`PRIVACY.md`](./PRIVACY.md).

---

## Building from Source

### Build Prerequisites

- **Xcode Command Line Tools** (`xcode-select --install`, tested with Swift 6.2.4 / clang 17) — `Xcode.app` is **not** needed
- **Node.js** & **npm** (tested with Node `v24.14.0` / npm `11.11.1`)

### 1. Build, Install & Test the Native Helper

```sh
# Build release binary, ad-hoc codesign, and register Firefox Native Messaging host
./scripts/install-native-host.sh

# Verify stdio framing, layouts, error handling, typing/emoji bar protocol, and clean EOF exit (9/9 assertions)
node ./scripts/test-native-host.mjs
```

To package a standalone macOS distribution tarball (`dist/touchbar-browser-helper-macos-<arch>.tar.gz` with `install.sh` and `uninstall.sh`):

```sh
./scripts/package-native-host.sh
```

### 2. Build, Lint & Load the Firefox Extension

```sh
cd browser-addon
npm ci
npm run build
npm run lint
```

Compiled extension files are written to `browser-addon/dist/`.

- **Watch mode** during development: `npm run dev`
- **Temporary load in Firefox**:
  1. Open `about:debugging#/runtime/this-firefox`.
  2. Click **Load Temporary Add-on…** and select `browser-addon/dist/manifest.json`.
  3. Click **Inspect** → **Console** to confirm: `Native helper ping response: { type: "ping", success: true, value: "pong" }`.

### 3. Packaging `.zip` & AMO Signing (Maintainers)

```sh
cd browser-addon
npm run package         # -> web-ext-artifacts/touchbar_addon_for_firefox-0.2.5.zip
npm run package:source  # -> web-ext-artifacts/touchbar_addon_for_firefox-0.2.5-source.zip
```

For AMO Unlisted/Listed signing CLI commands (`npm run sign:unlisted`, `npm run sign:listed`) and reviewer notes, see [`AMO_SUBMISSION.md`](./AMO_SUBMISSION.md).

> Note: The Gecko add-on ID in [`browser-addon/static/manifest.json`](./browser-addon/static/manifest.json) (`touchbar-addon-new-ff@visioncrizzal.github.com`) must match `allowed_extensions` in `~/Library/Application Support/Mozilla/NativeMessagingHosts/touchbar_browser_helper.json`.

---

## Roadmap

See [`ROADMAP.md`](./ROADMAP.md) for planned macOS startup/memory optimizations (Concept 3), cross-platform Native Messaging protocol standardization, and Linux expansion targeting **KAIT2EN Fedora Workstation** on T2 MacBooks.

---

## License

GNU General Public License v3.0 — see [`LICENSE`](./LICENSE).
