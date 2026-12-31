//
//  GlassControls.swift
//  touchbar-browser-helper
//

import Cocoa
import QuartzCore

/// Custom Dark Glass Touch Bar button with interruptible spring press feedback and smooth content crossfade.
@MainActor
final class GlassTouchBarButton: NSView {
  private let surfaceLayer = GlassSurfaceLayer()
  private let stackView = NSStackView()
  private let iconView = NSImageView()
  private let titleLabel = NSTextField(labelWithString: "")
  private var activeTouchIdentity: (any NSObjectProtocol & NSCopying)?

  var isEnabled: Bool = true {
    didSet {
      surfaceLayer.isControlEnabled = isEnabled
      iconView.alphaValue = isEnabled ? 1.0 : 0.5
      titleLabel.alphaValue = isEnabled ? 1.0 : 0.5
    }
  }

  var onAction: (() -> Void)?

  init(
    label: String,
    image: NSImage?,
    bezelColor: NSColor?,
    enabled: Bool,
    width: CGFloat?
  ) {
    super.init(frame: NSRect(x: 0, y: 0, width: width ?? 56, height: 30))
    wantsLayer = true
    allowedTouchTypes = [.direct]
    translatesAutoresizingMaskIntoConstraints = false

    layer?.masksToBounds = false
    layer?.addSublayer(surfaceLayer)

    iconView.imageScaling = .scaleProportionallyDown
    iconView.contentTintColor = .white
    iconView.setContentHuggingPriority(.required, for: .horizontal)
    iconView.translatesAutoresizingMaskIntoConstraints = false

    titleLabel.font = NSFont.systemFont(ofSize: 13, weight: .medium)
    titleLabel.textColor = .white
    titleLabel.lineBreakMode = .byTruncatingTail
    titleLabel.maximumNumberOfLines = 1
    titleLabel.setContentCompressionResistancePriority(.defaultHigh, for: .horizontal)

    stackView.orientation = .horizontal
    stackView.alignment = .centerY
    stackView.spacing = 5
    stackView.detachesHiddenViews = true
    stackView.edgeInsets = NSEdgeInsets(
      top: 0,
      left: width == nil ? 10 : 4,
      bottom: 0,
      right: width == nil ? 10 : 4
    )
    stackView.translatesAutoresizingMaskIntoConstraints = false
    stackView.addArrangedSubview(iconView)
    stackView.addArrangedSubview(titleLabel)
    addSubview(stackView)

    var constraints: [NSLayoutConstraint] = [
      heightAnchor.constraint(equalToConstant: 30),
      stackView.centerXAnchor.constraint(equalTo: centerXAnchor),
      stackView.centerYAnchor.constraint(equalTo: centerYAnchor),
      stackView.leadingAnchor.constraint(greaterThanOrEqualTo: leadingAnchor),
      stackView.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor),
    ]

    if let width = width {
      constraints.append(widthAnchor.constraint(equalToConstant: width))
    } else {
      constraints.append(widthAnchor.constraint(greaterThanOrEqualToConstant: 44))
    }

    NSLayoutConstraint.activate(constraints)

    configure(
      label: label,
      image: image,
      bezelColor: bezelColor,
      enabled: enabled,
      animated: false
    )
  }

  @available(*, unavailable)
  required init(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layout() {
    super.layout()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    surfaceLayer.frame = bounds
    CATransaction.commit()
  }

  func configure(
    label: String,
    image: NSImage?,
    bezelColor: NSColor?,
    enabled: Bool,
    animated: Bool
  ) {
    let contentChanged = titleLabel.stringValue != label || iconView.image !== image
    if animated && contentChanged {
      TouchBarMotion.crossfade(stackView.layer)
    }

    iconView.image = image
    iconView.isHidden = (image == nil)

    titleLabel.stringValue = label
    titleLabel.isHidden = label.isEmpty

    surfaceLayer.tintColor = bezelColor
    self.isEnabled = enabled
    if !animated {
      surfaceLayer.updateAppearance(animated: false)
    }
  }

  private func setPressed(_ pressed: Bool) {
    guard surfaceLayer.isPressed != pressed else { return }
    surfaceLayer.isPressed = pressed
    TouchBarMotion.animateScale(surfaceLayer, to: pressed ? 1.045 : 1.0)
  }

  override func touchesBegan(with event: NSEvent) {
    guard isEnabled else { return }
    if activeTouchIdentity != nil { return }
    guard let touch = event.touches(matching: .began, in: self).first else { return }
    activeTouchIdentity = touch.identity
    setPressed(true)
  }

  override func touchesMoved(with event: NSEvent) {
    guard let identity = activeTouchIdentity else { return }
    guard let touch = event.touches(matching: .moved, in: self).first(where: { $0.identity.isEqual(identity) }) else {
      return
    }
    let pt = touch.location(in: self)
    setPressed(bounds.insetBy(dx: -8, dy: -8).contains(pt))
  }

  override func touchesEnded(with event: NSEvent) {
    guard let identity = activeTouchIdentity else { return }
    guard let touch = event.touches(matching: .ended, in: self).first(where: { $0.identity.isEqual(identity) }) else {
      return
    }
    activeTouchIdentity = nil
    let pt = touch.location(in: self)
    let inside = bounds.insetBy(dx: -8, dy: -8).contains(pt)
    setPressed(false)
    if inside && isEnabled {
      onAction?()
    }
  }

  override func touchesCancelled(with event: NSEvent) {
    activeTouchIdentity = nil
    setPressed(false)
  }

  override func mouseDown(with event: NSEvent) {
    guard isEnabled else { return }
    setPressed(true)
  }

  override func mouseUp(with event: NSEvent) {
    let pt = convert(event.locationInWindow, from: nil)
    let inside = bounds.contains(pt)
    setPressed(false)
    if inside && isEnabled {
      onAction?()
    }
  }
}

/// Unified Dark Glass segmented pill (e.g. Back | Forward) with per-segment touch spring highlight.
@MainActor
final class GlassSegmentedView: NSView {
  private struct SegmentSlot {
    let container: NSView
    let highlightLayer: CALayer
    let iconView: NSImageView
    let titleLabel: NSTextField
    var enabled: Bool
  }

  private let surfaceLayer = GlassSurfaceLayer()
  private var slots: [SegmentSlot] = []
  private var dividers: [CALayer] = []
  private var activeTouchIdentity: (any NSObjectProtocol & NSCopying)?
  private var activeSegmentIndex: Int?

  var onSelectSegment: ((Int) -> Void)?

  init(segments: [SegmentSpec]) {
    let totalWidth = segments.reduce(CGFloat(0)) { $0 + CGFloat($1.width ?? 34) }
    super.init(frame: NSRect(x: 0, y: 0, width: max(totalWidth, 40), height: 30))
    wantsLayer = true
    allowedTouchTypes = [.direct]
    translatesAutoresizingMaskIntoConstraints = false

    layer?.masksToBounds = false
    layer?.addSublayer(surfaceLayer)

    let rowStack = NSStackView()
    rowStack.orientation = .horizontal
    rowStack.spacing = 0
    rowStack.alignment = .centerY
    rowStack.translatesAutoresizingMaskIntoConstraints = false
    addSubview(rowStack)

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: 30),
      rowStack.leadingAnchor.constraint(equalTo: leadingAnchor),
      rowStack.trailingAnchor.constraint(equalTo: trailingAnchor),
      rowStack.topAnchor.constraint(equalTo: topAnchor),
      rowStack.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])

    for (idx, spec) in segments.enumerated() {
      let slotView = NSView()
      slotView.wantsLayer = true
      slotView.translatesAutoresizingMaskIntoConstraints = false

      let highlight = CALayer()
      highlight.backgroundColor = NSColor(white: 1.0, alpha: 0.22).cgColor
      highlight.opacity = 0
      highlight.cornerRadius = 6.0
      highlight.cornerCurve = .continuous
      slotView.layer?.addSublayer(highlight)

      let iconView = NSImageView()
      iconView.imageScaling = .scaleProportionallyDown
      iconView.contentTintColor = .white
      iconView.translatesAutoresizingMaskIntoConstraints = false

      let label = NSTextField(labelWithString: "")
      label.font = NSFont.systemFont(ofSize: 12.5, weight: .medium)
      label.textColor = .white
      label.lineBreakMode = .byTruncatingTail

      let innerStack = NSStackView(views: [iconView, label])
      innerStack.orientation = .horizontal
      innerStack.spacing = 4
      innerStack.alignment = .centerY
      innerStack.detachesHiddenViews = true
      innerStack.translatesAutoresizingMaskIntoConstraints = false
      slotView.addSubview(innerStack)

      let segWidth = CGFloat(spec.width ?? 34)
      NSLayoutConstraint.activate([
        slotView.widthAnchor.constraint(equalToConstant: segWidth),
        slotView.heightAnchor.constraint(equalToConstant: 30),
        innerStack.centerXAnchor.constraint(equalTo: slotView.centerXAnchor),
        innerStack.centerYAnchor.constraint(equalTo: slotView.centerYAnchor),
      ])

      rowStack.addArrangedSubview(slotView)
      slots.append(
        SegmentSlot(
          container: slotView,
          highlightLayer: highlight,
          iconView: iconView,
          titleLabel: label,
          enabled: spec.enabled ?? true
        )
      )

      if idx < segments.count - 1 {
        let divider = CALayer()
        divider.backgroundColor = NSColor(white: 1.0, alpha: 0.16).cgColor
        surfaceLayer.addSublayer(divider)
        dividers.append(divider)
      }
    }

    update(segments: segments, animated: false)
  }

  @available(*, unavailable)
  required init(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layout() {
    super.layout()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    surfaceLayer.frame = bounds

    for (idx, slot) in slots.enumerated() {
      slot.highlightLayer.frame = slot.container.bounds.insetBy(dx: 2, dy: 2)
      if idx < dividers.count {
        let x = slot.container.frame.maxX
        dividers[idx].frame = CGRect(x: x - 0.5, y: 6, width: 1, height: bounds.height - 12)
      }
    }
    CATransaction.commit()
  }

  func update(segments: [SegmentSpec], animated: Bool) {
    for (idx, spec) in segments.enumerated() where idx < slots.count {
      let image = resolveTouchBarImage(
        symbol: spec.symbol,
        icon: spec.icon,
        accessibilityDescription: spec.label ?? spec.name
      )
      if animated && slots[idx].iconView.image !== image {
        TouchBarMotion.crossfade(slots[idx].container.layer)
      }
      slots[idx].iconView.image = image
      slots[idx].iconView.isHidden = (image == nil)

      let lbl = spec.label ?? ""
      slots[idx].titleLabel.stringValue = lbl
      slots[idx].titleLabel.isHidden = lbl.isEmpty

      let enabled = spec.enabled ?? true
      slots[idx].enabled = enabled
      slots[idx].container.alphaValue = enabled ? 1.0 : 0.42
    }
  }

  private func segmentIndex(at point: CGPoint) -> Int? {
    for (idx, slot) in slots.enumerated() where slot.container.frame.contains(point) {
      return idx
    }
    return nil
  }

  private func setHighlightedSegment(_ targetIndex: Int?) {
    for (idx, slot) in slots.enumerated() {
      let pressed = (idx == targetIndex && slot.enabled)
      CATransaction.begin()
      CATransaction.setAnimationDuration(0.12)
      slot.highlightLayer.opacity = pressed ? 1.0 : 0.0
      CATransaction.commit()
      if let layer = slot.container.layer {
        TouchBarMotion.animateScale(layer, to: pressed ? 1.06 : 1.0)
      }
    }
  }

  override func touchesBegan(with event: NSEvent) {
    if activeTouchIdentity != nil { return }
    guard let touch = event.touches(matching: .began, in: self).first else { return }
    let pt = touch.location(in: self)
    guard let idx = segmentIndex(at: pt), slots[idx].enabled else { return }
    activeTouchIdentity = touch.identity
    activeSegmentIndex = idx
    setHighlightedSegment(idx)
  }

  override func touchesMoved(with event: NSEvent) {
    guard let identity = activeTouchIdentity, let initialIdx = activeSegmentIndex else { return }
    guard let touch = event.touches(matching: .moved, in: self).first(where: { $0.identity.isEqual(identity) }) else {
      return
    }
    let pt = touch.location(in: self)
    let inside = slots[initialIdx].container.frame.insetBy(dx: -4, dy: -8).contains(pt)
    setHighlightedSegment(inside ? initialIdx : nil)
  }

  override func touchesEnded(with event: NSEvent) {
    guard let identity = activeTouchIdentity, let initialIdx = activeSegmentIndex else { return }
    guard let touch = event.touches(matching: .ended, in: self).first(where: { $0.identity.isEqual(identity) }) else {
      return
    }
    activeTouchIdentity = nil
    activeSegmentIndex = nil
    let pt = touch.location(in: self)
    let inside = slots[initialIdx].container.frame.insetBy(dx: -4, dy: -8).contains(pt)
    setHighlightedSegment(nil)
    if inside && slots[initialIdx].enabled {
      onSelectSegment?(initialIdx)
    }
  }

  override func touchesCancelled(with event: NSEvent) {
    activeTouchIdentity = nil
    activeSegmentIndex = nil
    setHighlightedSegment(nil)
  }

  override func mouseDown(with event: NSEvent) {
    let pt = convert(event.locationInWindow, from: nil)
    guard let idx = segmentIndex(at: pt), slots[idx].enabled else { return }
    activeSegmentIndex = idx
    setHighlightedSegment(idx)
  }

  override func mouseUp(with event: NSEvent) {
    guard let initialIdx = activeSegmentIndex else { return }
    activeSegmentIndex = nil
    let pt = convert(event.locationInWindow, from: nil)
    let inside = slots[initialIdx].container.frame.contains(pt)
    setHighlightedSegment(nil)
    if inside && slots[initialIdx].enabled {
      onSelectSegment?(initialIdx)
    }
  }
}

/// Dark Glass active tab selection pill hosted natively by NSScrubber (slides smoothly across tabs).
@MainActor
final class GlassScrubberSelectionView: NSScrubberSelectionView {
  private let surfaceLayer = GlassSurfaceLayer()

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    surfaceLayer.isActive = true
    surfaceLayer.updateAppearance(animated: false)
    layer?.addSublayer(surfaceLayer)
  }

  @available(*, unavailable)
  required init(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layout() {
    super.layout()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    surfaceLayer.frame = bounds
    CATransaction.commit()
  }
}

final class GlassScrubberSelectionStyle: NSScrubberSelectionStyle {
  override init() {
    super.init()
  }

  @available(*, unavailable)
  required init(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func makeSelectionView() -> NSScrubberSelectionView? {
    MainActor.assumeIsolated {
      GlassScrubberSelectionView()
    }
  }
}

/// Custom compact media scrub track with slim circular thumb replacing macOS's chunky stock slider.
@MainActor
final class GlassScrubTrackView: NSView {
  private let knobDiameter: CGFloat = 12
  private let restTrackHeight: CGFloat = 4
  private let activeTrackHeight: CGFloat = 5.5

  private let trackBgLayer = CALayer()
  private let trackFillLayer = CALayer()
  private let knobLayer = CALayer()

  private(set) var value: Double = 0.0
  private(set) var isDragging: Bool = false

  var trackColor: NSColor? {
    didSet {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      trackFillLayer.backgroundColor = (trackColor ?? NSColor.systemBlue).cgColor
      CATransaction.commit()
    }
  }

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    translatesAutoresizingMaskIntoConstraints = false
    layer?.masksToBounds = false

    trackBgLayer.backgroundColor = NSColor(white: 1.0, alpha: 0.24).cgColor
    trackBgLayer.cornerRadius = restTrackHeight / 2
    trackBgLayer.cornerCurve = .continuous

    trackFillLayer.backgroundColor = NSColor.systemBlue.cgColor
    trackFillLayer.cornerRadius = restTrackHeight / 2
    trackFillLayer.cornerCurve = .continuous

    knobLayer.bounds = CGRect(x: 0, y: 0, width: knobDiameter, height: knobDiameter)
    knobLayer.cornerRadius = knobDiameter / 2
    knobLayer.cornerCurve = .continuous
    knobLayer.backgroundColor = NSColor(white: 0.98, alpha: 1.0).cgColor
    knobLayer.borderWidth = 0.5
    knobLayer.borderColor = NSColor(white: 1.0, alpha: 0.95).cgColor
    knobLayer.shadowColor = NSColor.black.cgColor
    knobLayer.shadowOpacity = 0.45
    knobLayer.shadowRadius = 2.5
    knobLayer.shadowOffset = CGSize(width: 0, height: -0.5)

    layer?.addSublayer(trackBgLayer)
    layer?.addSublayer(trackFillLayer)
    layer?.addSublayer(knobLayer)

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: 30),
    ])
  }

  @available(*, unavailable)
  required init(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layout() {
    super.layout()
    updateLayerFrames()
  }

  func setValueFromRemote(_ newValue: Double) {
    guard !isDragging, newValue.isFinite else { return }
    value = min(max(newValue, 0.0), 1.0)
    updateLayerFrames()
  }

  func setLocalValue(_ newValue: Double) {
    guard newValue.isFinite else { return }
    value = min(max(newValue, 0.0), 1.0)
    updateLayerFrames()
  }

  func setDragging(_ dragging: Bool) {
    guard isDragging != dragging else { return }
    isDragging = dragging
    updateLayerFrames()
    TouchBarMotion.animateScale(knobLayer, to: dragging ? 1.25 : 1.0)
  }

  func valueForX(_ x: CGFloat) -> Double {
    let minX = knobDiameter / 2
    let maxX = max(minX, bounds.width - knobDiameter / 2)
    let span = maxX - minX
    guard span > 0 else { return 0.0 }
    let ratio = Double((x - minX) / span)
    return min(max(ratio, 0.0), 1.0)
  }

  private func updateLayerFrames() {
    let currentTrackHeight = isDragging ? activeTrackHeight : restTrackHeight
    let minX = knobDiameter / 2
    let maxX = max(minX, bounds.width - knobDiameter / 2)
    let span = max(0, maxX - minX)
    let trackY = (bounds.height - currentTrackHeight) / 2
    let knobCenterX = minX + CGFloat(value) * span

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    trackBgLayer.cornerRadius = currentTrackHeight / 2
    trackFillLayer.cornerRadius = currentTrackHeight / 2
    trackBgLayer.frame = CGRect(x: minX, y: trackY, width: span, height: currentTrackHeight)
    trackFillLayer.frame = CGRect(
      x: minX,
      y: trackY,
      width: max(0, knobCenterX - minX),
      height: currentTrackHeight
    )
    knobLayer.position = CGPoint(x: knobCenterX, y: bounds.midY)
    CATransaction.commit()
  }
}

/// Sleek media scrub slider used in both Dark Glass and Classic modes with full-container edge-proof touch tracking.
@MainActor
final class GlassSliderView: NSView {
  private static let edgeSnapThreshold = 0.015

  private let surfaceLayer = GlassSurfaceLayer()
  private let timestampLabel = NSTextField(labelWithString: "")
  private let trackView = GlassScrubTrackView(frame: .zero)
  private let useGlassStyle: Bool

  private var activeTouchIdentity: (any NSObjectProtocol & NSCopying)?
  private var isMouseDragging = false
  private var mediaDuration: Double?

  var onValueCommitted: ((Double) -> Void)?

  init(
    label: String?,
    value: Double,
    color: NSColor?,
    duration: Double? = nil,
    glassStyle: Bool = true
  ) {
    self.useGlassStyle = glassStyle
    super.init(frame: NSRect(x: 0, y: 0, width: 220, height: 30))
    wantsLayer = true
    allowedTouchTypes = [.direct]
    translatesAutoresizingMaskIntoConstraints = false

    if glassStyle {
      surfaceLayer.isSubtle = true
      layer?.addSublayer(surfaceLayer)
    } else {
      layer?.cornerRadius = 7.0
      layer?.cornerCurve = .continuous
      layer?.backgroundColor = NSColor(white: 1.0, alpha: 0.14).cgColor
    }

    timestampLabel.font = NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium)
    timestampLabel.textColor = NSColor(white: 0.92, alpha: 1.0)
    timestampLabel.alignment = .right
    timestampLabel.lineBreakMode = .byClipping
    timestampLabel.setContentHuggingPriority(.required, for: .horizontal)
    timestampLabel.setContentCompressionResistancePriority(.required, for: .horizontal)
    timestampLabel.translatesAutoresizingMaskIntoConstraints = false

    trackView.setContentHuggingPriority(.defaultLow, for: .horizontal)

    let stack = NSStackView(views: [timestampLabel, trackView])
    stack.orientation = .horizontal
    stack.alignment = .centerY
    stack.spacing = 8
    stack.detachesHiddenViews = true
    stack.edgeInsets = NSEdgeInsets(top: 0, left: 10, bottom: 0, right: 10)
    stack.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stack)

    let minWidth = widthAnchor.constraint(greaterThanOrEqualToConstant: 200)
    minWidth.priority = .defaultHigh

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: 30),
      minWidth,
      timestampLabel.widthAnchor.constraint(greaterThanOrEqualToConstant: 36),
      stack.leadingAnchor.constraint(equalTo: leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: trailingAnchor),
      stack.topAnchor.constraint(equalTo: topAnchor),
      stack.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])

    update(label: label, value: value, color: color, duration: duration, resetColorIfNil: true)
  }

  @available(*, unavailable)
  required init(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layout() {
    super.layout()
    if useGlassStyle {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      surfaceLayer.frame = bounds
      CATransaction.commit()
    }
  }

  func update(
    label: String?,
    value: Double?,
    color: NSColor?,
    duration: Double? = nil,
    resetColorIfNil: Bool = false
  ) {
    if let duration = duration {
      mediaDuration = (duration.isFinite && duration > 0) ? duration : nil
    } else if resetColorIfNil {
      mediaDuration = nil
    }

    if !trackView.isDragging {
      if let label = label {
        timestampLabel.stringValue = label
        timestampLabel.isHidden = label.isEmpty
      } else if resetColorIfNil {
        timestampLabel.stringValue = ""
        timestampLabel.isHidden = true
      }

      if let value = value {
        trackView.setValueFromRemote(value)
      }
    }

    if let color = color {
      trackView.trackColor = color
    } else if resetColorIfNil {
      trackView.trackColor = nil
    }
  }

  private func clampedValue(forPointInSelf pt: CGPoint) -> Double {
    let ptInTrack = trackView.convert(pt, from: self)
    return trackView.valueForX(ptInTrack.x)
  }

  private func snappedCommitValue(_ raw: Double) -> Double {
    let clamped = min(max(raw, 0.0), 1.0)
    if clamped <= Self.edgeSnapThreshold { return 0.0 }
    if clamped >= 1.0 - Self.edgeSnapThreshold { return 1.0 }
    return clamped
  }

  private func updateDragPreview(to newValue: Double) {
    trackView.setLocalValue(newValue)
    if let duration = mediaDuration, duration.isFinite, duration > 0 {
      timestampLabel.stringValue = Self.formatTimestamp(newValue * duration)
      timestampLabel.isHidden = false
    }
  }

  private func finishDragAndCommit(finalRawValue: Double) {
    let committed = snappedCommitValue(finalRawValue)
    updateDragPreview(to: committed)
    trackView.setDragging(false)
    onValueCommitted?(committed)
  }

  private static func formatTimestamp(_ seconds: Double) -> String {
    guard seconds.isFinite, seconds >= 0 else { return "0:00" }
    let total = Int(seconds.rounded(.down))
    let hrs = total / 3600
    let mins = (total % 3600) / 60
    let secs = total % 60
    if hrs > 0 {
      return String(format: "%d:%02d:%02d", hrs, mins, secs)
    }
    return String(format: "%d:%02d", mins, secs)
  }

  override func touchesBegan(with event: NSEvent) {
    if activeTouchIdentity != nil { return }
    guard let touch = event.touches(matching: .began, in: self).first else { return }
    activeTouchIdentity = touch.identity
    trackView.setDragging(true)
    updateDragPreview(to: clampedValue(forPointInSelf: touch.location(in: self)))
  }

  override func touchesMoved(with event: NSEvent) {
    guard let identity = activeTouchIdentity else { return }
    let matchingTouch =
      event.touches(matching: .moved, in: self).first(where: { $0.identity.isEqual(identity) })
      ?? event.touches(matching: .moved, in: nil).first(where: { $0.identity.isEqual(identity) })
    guard let touch = matchingTouch else { return }
    updateDragPreview(to: clampedValue(forPointInSelf: touch.location(in: self)))
  }

  override func touchesEnded(with event: NSEvent) {
    guard let identity = activeTouchIdentity else { return }
    let matchingTouch =
      event.touches(matching: .ended, in: self).first(where: { $0.identity.isEqual(identity) })
      ?? event.touches(matching: .ended, in: nil).first(where: { $0.identity.isEqual(identity) })
    activeTouchIdentity = nil
    let finalValue = matchingTouch.map { clampedValue(forPointInSelf: $0.location(in: self)) } ?? trackView.value
    finishDragAndCommit(finalRawValue: finalValue)
  }

  override func touchesCancelled(with event: NSEvent) {
    guard let identity = activeTouchIdentity else { return }
    let matchingTouch =
      event.touches(matching: .cancelled, in: self).first(where: { $0.identity.isEqual(identity) })
      ?? event.touches(matching: .cancelled, in: nil).first(where: { $0.identity.isEqual(identity) })
    activeTouchIdentity = nil
    if trackView.isDragging {
      let finalValue = matchingTouch.map { clampedValue(forPointInSelf: $0.location(in: self)) } ?? trackView.value
      finishDragAndCommit(finalRawValue: finalValue)
    }
  }

  override func mouseDown(with event: NSEvent) {
    isMouseDragging = true
    trackView.setDragging(true)
    let pt = convert(event.locationInWindow, from: nil)
    updateDragPreview(to: clampedValue(forPointInSelf: pt))
  }

  override func mouseDragged(with event: NSEvent) {
    guard isMouseDragging else { return }
    let pt = convert(event.locationInWindow, from: nil)
    updateDragPreview(to: clampedValue(forPointInSelf: pt))
  }

  override func mouseUp(with event: NSEvent) {
    guard isMouseDragging else { return }
    isMouseDragging = false
    let pt = convert(event.locationInWindow, from: nil)
    finishDragAndCommit(finalRawValue: clampedValue(forPointInSelf: pt))
  }
}
