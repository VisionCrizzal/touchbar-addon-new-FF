# Roadmap — `touchbar-addon-new-FF`

Lộ trình phát triển dài hạn cho **Touchbar Addon for Firefox**, gồm hai mục tiêu chính:
1. **Tối ưu khởi động, độ ổn định và RAM trên macOS** theo hướng **Concept 3** (giữ kiến trúc Native Messaging gọn nhẹ, không chạy daemon ngầm trên macOS).
2. **Mở rộng sang Linux** với nền tảng mục tiêu ưu tiên là **Fedora Workstation (GNOME Wayland)** cài qua **[KAIT2EN Fedora](https://kait2en.org/)** trên phần cứng **`MacBookPro16,1` (Intel T2)**.

> **Nguyên tắc kiến trúc đã chốt:**
> - **Một WebExtension duy nhất (`browser-addon/`)** cho cả macOS và Linux (chung Gecko ID `touchbar-addon-new-ff@visioncrizzal.github.com` và chung giao thức JSON Native Messaging).
> - **Trên macOS**: **không** thêm `LaunchAgent` chạy ngầm, **không** tự ý ghi đè `UserDefaults` của Firefox (giữ mẹo để 1 `FlexibleSpace` trong *View → Customize Touch Bar…* như hướng dẫn tự chọn cho người dùng).
> - **Zero telemetry / zero analytics / 100% xử lý cục bộ** trên cả macOS lẫn Linux.

---

## Kiến trúc đa nền tảng mục tiêu

```mermaid
flowchart LR
    EXT["Firefox WebExtension (browser-addon, 1 file .xpi chung)"]

    subgraph MAC["macOS Backend (hiện tại - Swift)"]
        MAC_HELPER["touchbar-browser-helper (SwiftPM, stdio)"]
        DFR["DFRFoundation + AppKit NSTouchBar"]
        MAC_HELPER --> DFR
    end

    subgraph LIN["Linux Backend - KAIT2EN Fedora Workstation (mục tiêu - Rust)"]
        LIN_BRIDGE["touchbar-linux-bridge (stdio Native Messaging shim)"]
        SOCK["Unix Socket ($XDG_RUNTIME_DIR/touchbar-browser-helper.sock)"]
        LIN_DAEMON["Touch Bar DRM Daemon (Rust: tiny-skia + resvg + zbus)"]
        GNOME["GNOME Wayland Active Window D-Bus (FocusChanged)"]
        FPRINT["fprintd Touch ID + MPRIS + Haptic (Taptic Engine)"]
        DRM["Kernel appletbdrm (/dev/dri/cardX) + evdev + hid-appletb-bl"]
        LIN_BRIDGE <--> SOCK
        SOCK <--> LIN_DAEMON
        GNOME --> LIN_DAEMON
        FPRINT --> LIN_DAEMON
        LIN_DAEMON --> DRM
    end

    EXT -- "Native Messaging (stdio JSON)" --> MAC_HELPER
    EXT -- "Native Messaging (stdio JSON)" --> LIN_BRIDGE
```

---

## Phase 1 — Tối ưu macOS hiện tại (Concept 3, `v0.2.6`)

Mục tiêu: rút ngắn tối đa thời gian hiện Touch Bar khi mở Firefox, triệt tiêu độ trễ re-present khi lớp phủ bị gián đoạn, và giảm RAM nhàn rỗi mà vẫn không chạy tiến trình nền khi đóng Firefox.

### 1.1 Non-blocking First Paint (không chờ tải favicon ở lần vẽ đầu)
- **Vấn đề hiện tại**: [`buildScrubberItemsAsync`](./browser-addon/src/globalTouchbar.js#L42-L77) đang `await Promise.all(windowTabs.map(tab => getFaviconBase64(tab.favIconUrl)))` trước khi gửi `change_layout` đầu tiên. Khi Firefox khôi phục 10–20 tab lúc khởi động, lần vẽ Touch Bar đầu tiên bị giữ lại chờ fetch/encode favicon.
- **Kế hoạch**:
  - [ ] Tách luồng lấy favicon trong [`browser-addon/src/faviconCache.js`](./browser-addon/src/faviconCache.js) và [`browser-addon/src/globalTouchbar.js`](./browser-addon/src/globalTouchbar.js): trả ngay cache hiện có (hoặc `globe` mặc định nếu chưa có cache) để gửi `change_layout` đầu tiên trong `< 30ms`.
  - [ ] Tải favicon còn thiếu ở nền, gom batch rồi cập nhật in-place qua `refreshScrubberOnly()` trong [`browser-addon/src/tabManagement.js`](./browser-addon/src/tabManagement.js).

### 1.2 Pre-present sớm & KVO chống rớt lớp phủ trên Swift Helper
- **Vấn đề hiện tại**:
  - [`TouchBarHandler.swift`](./touchbar-browser-helper/Sources/touchbar-browser-helper/TouchBarHandler.swift#L44-L59) chỉ gọi `touchbarStripVisible = true` khi `!layoutComponents.isEmpty`.
  - [`AppDelegate.swift`](./touchbar-browser-helper/Sources/touchbar-browser-helper/AppDelegate.swift#L109-L118) poll kiểm tra cửa sổ mỗi `0.35s`, nên nếu macOS/sheet hệ thống đẩy `touchbarStrip.isVisible` về `false`, có độ trễ tối đa ~350ms mới phủ lại.
- **Kế hoạch**:
  - [ ] Phủ sẵn dải khung cơ bản trong `applicationDidFinishLaunching` ngay khi Firefox đang frontmost có cửa sổ, không chờ gói `change_layout` đầu tiên.
  - [ ] Gắn KVO trực tiếp trên `touchbarStrip.isVisible` để tự re-present ngay ở tick runloop tiếp theo khi lớp phủ bị hạ bất ngờ trong lúc `shouldShowForFirefox == true` (có guard chống lặp vô hạn khi khóa màn hình/sleep).

### 1.3 Lazy-init Typing/Emoji để giảm RAM nhàn rỗi trên macOS
- **Thực trạng đã đo**: `touchbar-browser-helper` giữ ~129.5 MB physical footprint sau khi khởi tạo các framework Apple (`NSConcreteData` ~85.8 MB, `NSMutableDictionary` ~24.3 MB), trong khi `Swift.StringStorage` chỉ chiếm ~394 KB.
- **Kế hoạch**:
  - [ ] Đảm bảo `EmojiCatalog` (`EmojiFoundation`), `NLLanguageRecognizer` và `NSSpellChecker` chỉ khởi tạo lười khi người dùng bật tính năng Typing/Emoji và thực sự focus vào ô nhập liệu đầu tiên.
  - [ ] Đo lại bằng `vmmap` / `heap` để xác nhận mức giảm RAM lúc chỉ dùng Tabs + Media.

### 1.4 Cải thiện thanh trượt tiến trình Media & bố cục nút tua (YouTube / HTML5 Media)
- **Lỗi kéo hết cỡ 2 đầu (trái `0:00` / phải hết video) bị bật lại mốc cũ**:
  - **Nguyên nhân đã xác định**: Trong [`GlassScrubTrackView`](./touchbar-browser-helper/Sources/touchbar-browser-helper/UI/GlassControls.swift#L565-L601), khi kéo ngón tay sang hết mép trái (lẹm nhẹ sang nhãn `0:24` hoặc viền trái) hoặc sang hết mép phải khung slider, AppKit phát `touchesCancelled(with:)` làm đặt lại `isDragging = false` **mà không gọi `onValueCommitted?(value)`** — ngay sau đó `timeupdate` từ video kéo núm trượt giật ngược về mốc cũ.
  - [ ] Sửa cơ chế bắt chạm của `GlassSliderView` / `GlassScrubTrackView`: vẫn commit giá trị đã clamp (`0.0` ở mép trái, `1.0` ở mép phải) khi ngón tay trượt lố mép hoặc nhận `touchesCancelled` sau lúc đang kéo (và mở rộng vùng theo dõi chạm phủ cả khung `GlassSliderView` tính theo tọa độ `trackView` clamp trong `0.0...1.0`), đảm bảo kéo hết cỡ sang trái luôn về `0:00` và kéo hết cỡ sang phải luôn tới cuối video.
- **Cân đối bố cục nút tua 10s**:
  - [ ] Dời 2 nút tua `-10s` (`gobackward.10`) và `+10s` (`goforward.10`) từ bên trái sang **bên phải thanh trượt tiến trình** (`[ ▶ ] [ 0:24 ━━⬜━━ ] [ ↺10 ] [ ↻10 ]`) trong [`youtube.touchbar-packet`](./browser-addon/src/touchbar-packets/youtube.touchbar-packet#L221-L227) (và đồng bộ sang [`generic-media.touchbar-packet`](./browser-addon/src/touchbar-packets/generic-media.touchbar-packet)).

### 1.5 Cập nhật tài liệu người dùng
- [ ] Thêm mục **Tip: Loại bỏ hoàn toàn chớp Touch Bar mặc định của Firefox khi khởi động** trong [`README.md`](./README.md) (hướng dẫn kéo bỏ các nút mặc định và giữ lại 1 `FlexibleSpace` trong **View → Customize Touch Bar…**).

---

## Phase 2 — Chuẩn hóa Giao thức Đa Nền Tảng & Userscript Bridge (`v0.3.0`)

Mục tiêu: khóa chuẩn hợp đồng JSON giữa `browser-addon` và các helper native để macOS/Linux chạy chung 1 file `.xpi`, đồng thời mở khả năng tùy biến Touch Bar an toàn cho bất kỳ trang web nào qua Violentmonkey/Userscript mà không cần build lại `.xpi`.

### 2.1 Chuẩn hóa giao thức Native Messaging (`PROTOCOL.md`)
- [ ] Viết tài liệu đặc tả `PROTOCOL.md` từ [`MessageHandler.swift`](./touchbar-browser-helper/Sources/touchbar-browser-helper/MessageHandler.swift#L80-L316):
  - **Extension → Helper**: `ping`, `change_layout`, `update_item`, `dismiss_touchbar`, `set_config`, `typing_focus`, `typing_context`, `typing_blur`, `typing_expand`.
  - **Helper → Extension**: `ping` (`pong`), `action`, `typing_insert`, `typing_expand_request`, `typing_collapse_request`, `error`.
  - **7 loại component**: `button`, `slider`, `label`, `spacer`, `scrubber`, `popover`, `segmented`.
- [ ] Chuẩn hóa danh sách ~19 icon ngữ nghĩa (`symbol`): `chevron.left`, `chevron.right`, `arrow.clockwise`, `xmark`, `plus`, `arrow.uturn.backward`, `speaker.wave.2.fill`, `speaker.slash.fill`, `pin.fill`, `rectangle.stack`, `play.rectangle`, `play.rectangle.fill`, `face.smiling`, `house`, `play.fill`, `pause.fill`, `gobackward.10`, `goforward.10`, `globe` (macOS dùng SF Symbols, Linux map sang SVG vector nhúng sẵn).
- [ ] Mở rộng phản hồi `pong` với `platform` (`"macos"` | `"linux"`) và `capabilities` (tương thích ngược với helper cũ) để Popup Settings tự ẩn các tuỳ chọn đặc thù macOS (*Replace native Touch Bar*, *Full width*) khi chạy trên Linux.

### 2.2 Opt-in Userscript JSON Bridge (Violentmonkey / Tampermonkey)
- **Ý tưởng**: Cho phép Userscript chạy trong Violentmonkey (nằm ở page context, có thể hook sâu vào player/state nội bộ của YouTube, Spotify Web, SoundCloud, web phim, Notion...) gửi layout Touch Bar riêng sang content script của `touchbar-addon-new-FF` qua `CustomEvent` / `window.postMessage` và nhận ngược lại sự kiện chạm nút / kéo slider — **dùng chung tự động trên cả macOS lẫn Linux** mà không cần đóng gói hay ký lại `.xpi`.
- **Ràng buộc an toàn & tuân thủ AMO**:
  - [ ] **Chỉ truyền dữ liệu JSON thuần (Data-only)**: tuyệt đối không nhận/thực thi code JS, không `eval`, không `userScripts` API.
  - [ ] **Mặc định tắt (Opt-in) + Domain Allowlist**: chỉ kích hoạt khi người dùng tự bật trong Popup Settings và khai báo/xác nhận domain cho phép.
  - [ ] **Kiểm duyệt chặt schema & cách ly phạm vi tab**: giới hạn loại component hợp lệ, số lượng nút tối đa, độ dài nhãn và whitelist `symbol`; chỉ cho phép điều khiển layout nội bộ của chính tab đó, **chặn tuyệt đối** các lệnh global trình duyệt (`__global_*`, đóng/mở tab khác, thay đổi cài đặt helper).
  - [ ] Kèm sẵn 1–2 file Userscript mẫu (ví dụ mẫu YouTube mở rộng hoặc custom media controls) để người dùng cài trực tiếp vào Violentmonkey dùng ngay.

---

## Phase 3 — Linux Helper cho KAIT2EN Fedora Workstation (`MacBookPro16,1`, `v0.4.0`)

> **Lợi thế trên Linux**: Firefox bản Linux không biên dịch `nsTouchBar.mm`, nên **không có Touch Bar mặc định của trình duyệt** để chớp nháy hay tranh quyền hiển thị như trên macOS.

### 3.1 Nền tảng mục tiêu ưu tiên: KAIT2EN Fedora Workstation (GNOME Wayland)
- **Hệ điều hành**: Stock **Fedora Workstation (GNOME Wayland)** + bộ module DKMS từ **[KAIT2EN Fedora](https://kait2en.org/)** (`https://github.com/kaiT2en/KaiT2en-Fedora`), hỗ trợ sẵn trên `MacBookPro16,1`:
  - `apple_t2_bridge` + `appletbdrm` (`/dev/dri/cardX`) + `hid-appletb-bl` + `hid-multitouch` / `evdev`.
  - Touch ID (`fprintd`), Hybrid GPU offload (`iGPU` chính, `dGPU` tự ngủ `D3cold`), T2 Zone Power, Audio DSP, Taptic Engine.
- **Native Messaging trên Firefox Linux**: đăng ký tại `~/.mozilla/native-messaging-hosts/touchbar_browser_helper.json`.

### 3.2 Kiến trúc Rust & Cộng sinh với `kait2en-touchbar`
Trên Linux, **chỉ 1 tiến trình được giữ quyền DRM Master trên `/dev/dri/cardX`**. Điểm rất thuận lợi là daemon Touch Bar của KAIT2EN (`kait2en-touchbar`, viết bằng **Rust**, giấy phép **`GPL-3.0-or-later`** — tương thích trực tiếp với `GPL-3.0` của dự án này) đã dùng sẵn đúng stack tối ưu: `drm`, `input`, `tiny-skia`, `resvg`, `ab_glyph`, `zbus`, `serde`, đồng thời hỗ trợ sẵn **Touch ID prompt**, **chế độ tối tiết kiệm pin**, **cử chỉ 2/3 ngón chỉnh volume/độ sáng**, và **rung Taptic Engine (`haptic.rs`)**.

Lộ trình triển khai hỗ trợ 2 chế độ (cùng chung 1 giao thức Unix socket + stdio bridge):
1. **Chế độ ưu tiên (Tích hợp/Mở rộng trên nền `kait2en-touchbar` — App Overlay Layer)**:
   - [ ] Thiết kế lớp **External App Overlay** nhận JSON layout qua Unix socket (`$XDG_RUNTIME_DIR/touchbar-browser-helper.sock`) từ tiến trình bridge mỏng `touchbar-linux-bridge` (do Firefox gọi qua stdio).
   - [ ] Thứ tự ưu tiên hiển thị rõ ràng: **Touch ID prompt (`touchid.rs`) > Firefox Touch Bar (khi Firefox đang focus) > thanh Dark-first / Media / F-keys mặc định của KAIT2EN**.
   - [ ] Tận dụng luôn phản hồi rung Taptic Engine (`haptic.rs`) khi bấm nút Touch Bar trong Firefox và cơ chế tự tắt/dim đèn nền (`backlight.rs`) để tối ưu pin tối đa.
2. **Chế độ dự phòng (Standalone `touchbar-linux-daemon`)**:
   - [ ] Cho phép chạy độc lập (khi tắt `kait2en-touchbar.service` hoặc chạy trên T2Linux/Asahi Linux không dùng KAIT2EN), giữ DRM Master + fallback hàng phím F/Media tiêu chuẩn khi rời khỏi Firefox.

### 3.3 Theo dõi cửa sổ Active (Ưu tiên GNOME Wayland trên Fedora Workstation)
Xây dựng trait `ActiveWindowMonitor` theo thứ tự ưu tiên:
- [ ] **Tier 1 — GNOME Wayland (Fedora Workstation, GNOME 47/48+)**: nghe tín hiệu D-Bus thời gian thực (`FocusChanged`) qua `zbus` từ extension gọn nhẹ (hỗ trợ [`focused-window-dbus`](https://github.com/flexagoon/focused-window-dbus) hoặc mini GNOME Shell extension đóng gói kèm bộ cài) để biết chính xác khi nào cửa sổ `firefox` / `org.mozilla.firefox` đang focus (`< 5ms`, không poll).
- [ ] **Tier 2 — Môi trường mở rộng (sau MVP)**: KDE Plasma Wayland (KWin D-Bus), Hyprland / Sway IPC, và X11 (`_NET_ACTIVE_WINDOW`).

### 3.4 Bộ vẽ Dark Glass 2D & Cử chỉ cảm ứng (Rust)
- [ ] Render trực tiếp lên DRM framebuffer bằng `tiny-skia` + `ab_glyph` + `resvg` (ánh xạ bộ ~19 `symbol` sang SVG) + decoder PNG cho favicon base64 (mục tiêu RAM **~10–25 MB**, không phụ thuộc GTK/Qt/Electron).
- [ ] Hỗ trợ đầy đủ 7 component của giao thức: `button`, `segmented`, `scrubber` (cuộn ngón tay mượt cho tab bar + favicon + audio/mute/pin badge), `slider` (tua YouTube/HTML5 media), `label`, `spacer`, `popover`.

---

## Phase 4 — Typing/Emoji trên Linux & Đóng gói phát hành (`v0.5.0`)

Mục tiêu: đạt feature parity với macOS và cài đặt một lệnh trên Fedora Workstation.

- [ ] **Emoji Picker 9 nhóm offline**: nhúng metadata Unicode CLDR gọn nhẹ + vẽ emoji màu từ font hệ thống (`Noto Color Emoji` trên Fedora), lưu danh sách dùng gần đây tại `$XDG_STATE_HOME/touchbar-browser-helper/recent_emojis.json`.
- [ ] **Gợi ý gõ EN/VI cục bộ**: dùng từ điển nhẹ cục bộ (`hunspell` hệ thống hoặc prefix trie nhỏ gọn) + gợi ý emoji theo từ khóa, giữ nguyên bộ lọc bỏ qua password/OTP/thẻ tín dụng từ [`typingAssistant.js`](./browser-addon/src/typingAssistant.js).
- [ ] **Bộ cài & phát hành tự động cho Fedora**:
  - Thêm `scripts/install-linux.sh` và `scripts/uninstall-linux.sh` (cài binary, tạo `~/.mozilla/native-messaging-hosts/touchbar_browser_helper.json`, cài `systemd` unit + rule `udev` / tích hợp `kait2en-touchbar`).
  - Phát hành thêm `touchbar-browser-helper-linux-x86_64.tar.gz` trên GitHub Releases song song với file `.xpi` và bản helper macOS.

---

## Tiêu chí kiểm chứng (Verification Gates)

| Phase | Điều kiện hoàn thành |
| --- | --- |
| **Phase 1 (macOS Concept 3)** | `npm run build` + `web-ext lint -s ./dist --warnings-as-errors` = 0; `node ./scripts/test-native-host.mjs` pass 100%; kéo thanh trượt Media hết cỡ trái (`0:00`) / phải (cuối video) không giật về mốc cũ và 2 nút tua 10s nằm bên phải; thời gian vẽ lần đầu & RAM nhàn rỗi giảm rõ rệt. |
| **Phase 2 (Protocol v1 & Bridge)** | Hoàn tất `PROTOCOL.md` + test bộ JSON protocol; Popup Settings đọc `capabilities` từ `pong` tương thích ngược; Userscript JSON Bridge mặc định tắt, qua kiểm tra từ chối payload sai schema / domain ngoài allowlist / tiền tố `__global_*`, và `web-ext lint --warnings-as-errors` = 0. |
| **Phase 3 (KAIT2EN Fedora MVP)** | Chạy thực tế trên `MacBookPro16,1` cài KAIT2EN Fedora Workstation (GNOME Wayland): chuyển mượt giữa Firefox Dark Glass Touch Bar và chế độ mặc định KAIT2EN/Touch ID; không xung đột DRM; RAM daemon `< 30 MB`. |
| **Phase 4 (Linux Full)** | Emoji Picker + gợi ý gõ EN/VI chạy ổn định trên Firefox Fedora; `install-linux.sh` / `uninstall-linux.sh` sạch sẽ không để lại file thừa. |
