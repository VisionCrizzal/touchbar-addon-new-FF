import AppKit

extension NSTouchBarItem.Identifier {
  static let typingEmojiToggle = NSTouchBarItem.Identifier("\(identifierPrefix).typing.emojiToggle")
  static let typingCollapse = NSTouchBarItem.Identifier("\(identifierPrefix).typing.collapse")
  static let typingCandidates = NSTouchBarItem.Identifier("\(identifierPrefix).typing.candidates")
  static let emojiClose = NSTouchBarItem.Identifier("\(identifierPrefix).emoji.close")
  static let emojiCategoryPopover = NSTouchBarItem.Identifier("\(identifierPrefix).emoji.categoryPopover")
  static let emojiScrubber = NSTouchBarItem.Identifier("\(identifierPrefix).emoji.scrubber")
}

@MainActor
private final class TypingActionButton: NSView {
  private static let classicDarkColor = NSColor(red: 0.16, green: 0.19, blue: 0.23, alpha: 1.0)
  private static let classicLightColor = NSColor(white: 0.72, alpha: 1.0)
  private static let classicActiveColor = NSColor(white: 0.34, alpha: 1.0)

  private let glassLayer = GlassSurfaceLayer()
  private let iconView = NSImageView()
  private let chevronView = NSImageView()
  private let preferredWidth: CGFloat
  private let pointSize: CGFloat
  private let lightSurfaceInClassicMode: Bool

  private var symbolName: String
  private var secondarySymbolName: String?
  private var glassStyle: Bool
  private var isHighlightedState = false
  private var widthConstraint: NSLayoutConstraint?

  var isSelected: Bool = false {
    didSet {
      updateAppearance(animated: true)
    }
  }

  var onTap: (() -> Void)?

  init(
    symbolName: String,
    secondarySymbolName: String? = nil,
    preferredWidth: CGFloat,
    pointSize: CGFloat = 14,
    lightSurfaceInClassicMode: Bool = false,
    glassStyle: Bool = true,
    accessibilityLabel: String? = nil
  ) {
    self.symbolName = symbolName
    self.secondarySymbolName = secondarySymbolName
    self.preferredWidth = preferredWidth
    self.pointSize = pointSize
    self.lightSurfaceInClassicMode = lightSurfaceInClassicMode
    self.glassStyle = glassStyle
    super.init(frame: .zero)

    wantsLayer = true
    allowedTouchTypes = [.direct]
    setAccessibilityElement(true)
    setAccessibilityRole(.button)
    if let accessibilityLabel {
      setAccessibilityLabel(accessibilityLabel)
    }

    glassLayer.cornerRadius = 6
    layer?.addSublayer(glassLayer)

    let stack = NSStackView()
    stack.orientation = .horizontal
    stack.alignment = .centerY
    stack.spacing = 4
    stack.translatesAutoresizingMaskIntoConstraints = false

    iconView.imageScaling = .scaleProportionallyDown
    stack.addArrangedSubview(iconView)

    chevronView.imageScaling = .scaleProportionallyDown
    chevronView.isHidden = (secondarySymbolName == nil)
    stack.addArrangedSubview(chevronView)

    addSubview(stack)

    let width = widthAnchor.constraint(equalToConstant: preferredWidth)
    width.priority = .required
    widthConstraint = width

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: 30),
      width,
      stack.centerXAnchor.constraint(equalTo: centerXAnchor),
      stack.centerYAnchor.constraint(equalTo: centerYAnchor),
    ])

    setContentHuggingPriority(.required, for: .horizontal)
    setContentCompressionResistancePriority(.required, for: .horizontal)

    refreshIcons()
    updateAppearance(animated: false)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layout() {
    super.layout()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    glassLayer.frame = bounds
    CATransaction.commit()
    layer?.cornerRadius = 6
    layer?.cornerCurve = .continuous
  }

  func setSymbol(_ name: String) {
    guard symbolName != name else { return }
    symbolName = name
    refreshIcons()
  }

  func setGlassStyle(_ enabled: Bool) {
    guard glassStyle != enabled else { return }
    glassStyle = enabled
    refreshIcons()
    updateAppearance(animated: false)
  }

  private func refreshIcons() {
    let usesDarkGlyph = (!glassStyle && lightSurfaceInClassicMode)
    let primaryTint: NSColor = usesDarkGlyph ? .black : .white

    if let img = resolveTouchBarImage(
      symbol: symbolName,
      icon: nil,
      accessibilityDescription: accessibilityLabel(),
      pointSize: pointSize
    ) {
      let colored = img.copy() as? NSImage ?? img
      colored.isTemplate = true
      iconView.image = colored
      iconView.contentTintColor = primaryTint
    }

    if let secondary = secondarySymbolName,
       let chevImg = resolveTouchBarImage(
         symbol: secondary,
         icon: nil,
         pointSize: 10.5
       ) {
      let colored = chevImg.copy() as? NSImage ?? chevImg
      colored.isTemplate = true
      chevronView.image = colored
      chevronView.contentTintColor = NSColor(white: 0.72, alpha: 1.0)
      chevronView.isHidden = false
    } else {
      chevronView.isHidden = true
    }
  }

  private func updateAppearance(animated: Bool) {
    if glassStyle {
      layer?.backgroundColor = NSColor.clear.cgColor
      glassLayer.isHidden = false
      glassLayer.isActive = isSelected
      glassLayer.isPressed = isHighlightedState
      glassLayer.updateAppearance(animated: animated)
    } else {
      glassLayer.isHidden = true
      let baseColor: NSColor
      if isSelected {
        baseColor = Self.classicActiveColor
      } else if lightSurfaceInClassicMode {
        baseColor = Self.classicLightColor
      } else {
        baseColor = Self.classicDarkColor
      }
      layer?.backgroundColor = isHighlightedState
        ? baseColor.blended(withFraction: 0.18, of: .white)?.cgColor ?? baseColor.cgColor
        : baseColor.cgColor
    }
  }

  override func touchesBegan(with event: NSEvent) {
    super.touchesBegan(with: event)
    isHighlightedState = true
    updateAppearance(animated: true)
    if let rootLayer = layer {
      TouchBarMotion.animateScale(rootLayer, to: 1.04)
    }
  }

  override func touchesEnded(with event: NSEvent) {
    super.touchesEnded(with: event)
    let endedInside = event.touches(matching: .ended, in: self).contains { touch in
      bounds.contains(touch.location(in: self))
    }
    resetHighlight()
    if endedInside {
      onTap?()
    }
  }

  override func touchesCancelled(with event: NSEvent) {
    super.touchesCancelled(with: event)
    resetHighlight()
  }

  override func mouseDown(with event: NSEvent) {
    isHighlightedState = true
    updateAppearance(animated: true)
    if let rootLayer = layer {
      TouchBarMotion.animateScale(rootLayer, to: 1.04)
    }
  }

  override func mouseUp(with event: NSEvent) {
    let point = convert(event.locationInWindow, from: nil)
    let inside = bounds.contains(point)
    resetHighlight()
    if inside {
      onTap?()
    }
  }

  private func resetHighlight() {
    isHighlightedState = false
    updateAppearance(animated: true)
    if let rootLayer = layer {
      TouchBarMotion.animateScale(rootLayer, to: 1.0)
    }
  }
}

@MainActor
final class CandidatePillButton: NSView {
  private static let classicSlateColor = NSColor(red: 0.16, green: 0.19, blue: 0.23, alpha: 1.0)

  private let glassLayer = GlassSurfaceLayer()
  private let titleLabel = NSTextField(labelWithString: "")
  private var candidate: CandidateItem?
  private var glassStyle = true
  private var isPressedState = false

  var onSelect: ((CandidateItem) -> Void)?

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    allowedTouchTypes = [.direct]
    setAccessibilityElement(true)
    setAccessibilityRole(.button)

    glassLayer.cornerRadius = 6
    layer?.addSublayer(glassLayer)

    titleLabel.alignment = .center
    titleLabel.lineBreakMode = .byTruncatingTail
    titleLabel.maximumNumberOfLines = 1
    titleLabel.textColor = .white
    titleLabel.font = NSFont.systemFont(ofSize: 13.5, weight: .medium)
    titleLabel.wantsLayer = true
    titleLabel.translatesAutoresizingMaskIntoConstraints = false
    titleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

    addSubview(titleLabel)

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: 30),
      titleLabel.leadingAnchor.constraint(greaterThanOrEqualTo: leadingAnchor, constant: 8),
      titleLabel.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -8),
      titleLabel.centerXAnchor.constraint(equalTo: centerXAnchor),
      titleLabel.centerYAnchor.constraint(equalTo: centerYAnchor),
    ])

    updateSurface(animated: false)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layout() {
    super.layout()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    glassLayer.frame = bounds
    CATransaction.commit()
    layer?.cornerRadius = 6
    layer?.cornerCurve = .continuous
  }

  func configure(candidate: CandidateItem, glassStyle: Bool) {
    let textChanged = self.candidate?.displayText != candidate.displayText
    let kindChanged = self.candidate?.kind != candidate.kind
    let styleChanged = self.glassStyle != glassStyle

    self.candidate = candidate
    self.glassStyle = glassStyle

    if kindChanged || titleLabel.stringValue.isEmpty {
      titleLabel.font = (candidate.kind == "emoji")
        ? NSFont.systemFont(ofSize: 18)
        : NSFont.systemFont(ofSize: 13.5, weight: .medium)
    }

    if textChanged {
      titleLabel.stringValue = candidate.displayText
      setAccessibilityLabel(candidate.displayText)
      TouchBarMotion.crossfade(titleLabel.layer, duration: 0.12)
    }

    if styleChanged {
      updateSurface(animated: false)
    }
  }

  func setGlassStyle(_ enabled: Bool) {
    guard glassStyle != enabled else { return }
    glassStyle = enabled
    updateSurface(animated: false)
  }

  private func updateSurface(animated: Bool) {
    if glassStyle {
      layer?.backgroundColor = NSColor.clear.cgColor
      glassLayer.isHidden = false
      glassLayer.isPressed = isPressedState
      glassLayer.updateAppearance(animated: animated)
    } else {
      glassLayer.isHidden = true
      let base = Self.classicSlateColor
      layer?.backgroundColor = isPressedState
        ? base.blended(withFraction: 0.16, of: .white)?.cgColor ?? base.cgColor
        : base.cgColor
    }
  }

  override func touchesBegan(with event: NSEvent) {
    super.touchesBegan(with: event)
    isPressedState = true
    updateSurface(animated: true)
    if let rootLayer = layer {
      TouchBarMotion.animateScale(rootLayer, to: 1.03)
    }
  }

  override func touchesEnded(with event: NSEvent) {
    super.touchesEnded(with: event)
    let endedInside = event.touches(matching: .ended, in: self).contains { touch in
      bounds.contains(touch.location(in: self))
    }
    resetPress()
    if endedInside, let candidate {
      onSelect?(candidate)
    }
  }

  override func touchesCancelled(with event: NSEvent) {
    super.touchesCancelled(with: event)
    resetPress()
  }

  override func mouseDown(with event: NSEvent) {
    isPressedState = true
    updateSurface(animated: true)
    if let rootLayer = layer {
      TouchBarMotion.animateScale(rootLayer, to: 1.03)
    }
  }

  override func mouseUp(with event: NSEvent) {
    let point = convert(event.locationInWindow, from: nil)
    let inside = bounds.contains(point)
    resetPress()
    if inside, let candidate {
      onSelect?(candidate)
    }
  }

  private func resetPress() {
    isPressedState = false
    updateSurface(animated: true)
    if let rootLayer = layer {
      TouchBarMotion.animateScale(rootLayer, to: 1.0)
    }
  }
}

@MainActor
final class TypingCandidateBarView: NSView {
  private static let maxSlots = 4

  private let stackView = NSStackView()
  private var pillButtons: [CandidatePillButton] = []

  var onSelectCandidate: ((CandidateItem) -> Void)?

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    stackView.orientation = .horizontal
    stackView.alignment = .centerY
    stackView.distribution = .fillEqually
    stackView.spacing = 4
    stackView.detachesHiddenViews = true
    stackView.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stackView)

    for _ in 0..<Self.maxSlots {
      let button = CandidatePillButton()
      button.isHidden = true
      button.onSelect = { [weak self] item in
        self?.onSelectCandidate?(item)
      }
      pillButtons.append(button)
      stackView.addArrangedSubview(button)
    }

    let minWidth = widthAnchor.constraint(greaterThanOrEqualToConstant: 280)
    minWidth.priority = .defaultHigh

    NSLayoutConstraint.activate([
      heightAnchor.constraint(equalToConstant: 30),
      minWidth,
      stackView.leadingAnchor.constraint(equalTo: leadingAnchor),
      stackView.trailingAnchor.constraint(equalTo: trailingAnchor),
      stackView.topAnchor.constraint(equalTo: topAnchor),
      stackView.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])

    setContentHuggingPriority(.defaultLow, for: .horizontal)
    setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  func update(candidates: [CandidateItem], glassStyle: Bool) {
    for (index, button) in pillButtons.enumerated() {
      if index < candidates.count {
        button.configure(candidate: candidates[index], glassStyle: glassStyle)
        button.isHidden = false
      } else {
        button.isHidden = true
      }
    }
  }

  func setGlassStyle(_ enabled: Bool) {
    for button in pillButtons {
      button.setGlassStyle(enabled)
    }
  }
}

@MainActor
final class EmojiHeaderItemView: NSScrubberItemView {
  static let reuseIdentifier = NSUserInterfaceItemIdentifier("typing.emojiHeader")

  private let titleField = NSTextField(labelWithString: "")

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    titleField.font = Self.headerFont
    titleField.textColor = NSColor(white: 0.62, alpha: 1.0)
    titleField.lineBreakMode = .byTruncatingTail
    titleField.maximumNumberOfLines = 1
    titleField.translatesAutoresizingMaskIntoConstraints = false
    addSubview(titleField)

    NSLayoutConstraint.activate([
      titleField.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 8),
      titleField.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -8),
      titleField.centerYAnchor.constraint(equalTo: centerYAnchor),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func prepareForReuse() {
    super.prepareForReuse()
    titleField.stringValue = ""
  }

  func configure(title: String) {
    titleField.stringValue = title
  }

  static let headerFont = NSFont.systemFont(ofSize: 13, weight: .regular)
}

@MainActor
final class EmojiCellItemView: NSScrubberItemView {
  static let reuseIdentifier = NSUserInterfaceItemIdentifier("typing.emojiCell")

  private let emojiField = NSTextField(labelWithString: "")

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    emojiField.font = NSFont.systemFont(ofSize: 22)
    emojiField.alignment = .center
    emojiField.lineBreakMode = .byClipping
    emojiField.maximumNumberOfLines = 1
    emojiField.translatesAutoresizingMaskIntoConstraints = false
    addSubview(emojiField)

    NSLayoutConstraint.activate([
      emojiField.centerXAnchor.constraint(equalTo: centerXAnchor),
      emojiField.centerYAnchor.constraint(equalTo: centerYAnchor),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func prepareForReuse() {
    super.prepareForReuse()
    emojiField.stringValue = ""
    if let rootLayer = layer {
      TouchBarMotion.animateScale(rootLayer, to: 1.0)
    }
  }

  func configure(emoji: String) {
    emojiField.stringValue = emoji
    setAccessibilityLabel(emoji)
  }

  func flashTapFeedback() {
    guard let rootLayer = layer, !TouchBarMotion.reduceMotion else { return }
    TouchBarMotion.animateScale(rootLayer, to: 1.15)
    Task { @MainActor [weak self] in
      try? await Task.sleep(nanoseconds: 100_000_000)
      guard let self, let rootLayer = self.layer else { return }
      TouchBarMotion.animateScale(rootLayer, to: 1.0)
    }
  }
}

@MainActor
final class EmojiScrubberController:
  NSObject,
  NSScrubberDataSource,
  NSScrubberDelegate,
  @MainActor NSScrubberFlowLayoutDelegate
{
  private enum Entry {
    case header(id: String, title: String)
    case emoji(String)
  }

  let scrubber: NSScrubber
  var onSelectEmoji: ((String) -> Void)?

  private(set) var categories: [EmojiCatalog.Category] = []
  private var entries: [Entry] = []
  private var categoryStartIndices: [String: Int] = [:]
  private var isUpdatingSelection = false

  override init() {
    let scrubber = NSScrubber()
    let flowLayout = NSScrubberFlowLayout()
    flowLayout.itemSpacing = 2

    scrubber.scrubberLayout = flowLayout
    scrubber.mode = .free
    scrubber.selectionBackgroundStyle = nil
    scrubber.selectionOverlayStyle = nil
    scrubber.showsAdditionalContentIndicators = true
    scrubber.showsArrowButtons = false
    scrubber.translatesAutoresizingMaskIntoConstraints = false

    let minWidth = scrubber.widthAnchor.constraint(greaterThanOrEqualToConstant: 260)
    minWidth.priority = .defaultHigh
    NSLayoutConstraint.activate([
      scrubber.heightAnchor.constraint(equalToConstant: 30),
      minWidth,
    ])
    scrubber.setContentHuggingPriority(.defaultLow, for: .horizontal)
    scrubber.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

    self.scrubber = scrubber
    super.init()

    scrubber.register(EmojiHeaderItemView.self, forItemIdentifier: EmojiHeaderItemView.reuseIdentifier)
    scrubber.register(EmojiCellItemView.self, forItemIdentifier: EmojiCellItemView.reuseIdentifier)
    scrubber.dataSource = self
    scrubber.delegate = self

    reloadCatalog(refreshRecents: false)
  }

  func reloadCatalog(refreshRecents: Bool) {
    let loadedCategories = EmojiCatalog.shared.categories(refreshRecents: refreshRecents)
    categories = loadedCategories

    var builtEntries: [Entry] = []
    var startMap: [String: Int] = [:]
    for category in loadedCategories {
      startMap[category.id] = builtEntries.count
      builtEntries.append(.header(id: category.id, title: category.name))
      for emoji in category.emojis {
        builtEntries.append(.emoji(emoji))
      }
    }

    entries = builtEntries
    categoryStartIndices = startMap

    isUpdatingSelection = true
    scrubber.reloadData()
    scrubber.selectedIndex = -1
    isUpdatingSelection = false
  }

  func scrollToCategory(id: String) {
    guard let index = categoryStartIndices[id], index < entries.count else { return }
    if TouchBarMotion.reduceMotion {
      scrubber.scrollItem(at: index, to: .leading)
    } else {
      scrubber.animator().scrollItem(at: index, to: .leading)
    }
  }

  func scrollToStart() {
    guard !entries.isEmpty else { return }
    scrubber.scrollItem(at: 0, to: .leading)
  }

  func numberOfItems(for scrubber: NSScrubber) -> Int {
    entries.count
  }

  func scrubber(_ scrubber: NSScrubber, viewForItemAt index: Int) -> NSScrubberItemView {
    guard index >= 0, index < entries.count else {
      return EmojiCellItemView()
    }

    switch entries[index] {
    case .header(_, let title):
      let view = (scrubber.makeItem(
        withIdentifier: EmojiHeaderItemView.reuseIdentifier,
        owner: nil
      ) as? EmojiHeaderItemView) ?? EmojiHeaderItemView()
      view.configure(title: title)
      return view
    case .emoji(let emoji):
      let view = (scrubber.makeItem(
        withIdentifier: EmojiCellItemView.reuseIdentifier,
        owner: nil
      ) as? EmojiCellItemView) ?? EmojiCellItemView()
      view.configure(emoji: emoji)
      return view
    }
  }

  func scrubber(
    _ scrubber: NSScrubber,
    layout: NSScrubberFlowLayout,
    sizeForItemAt itemIndex: Int
  ) -> NSSize {
    guard itemIndex >= 0, itemIndex < entries.count else {
      return NSSize(width: 36, height: 30)
    }

    switch entries[itemIndex] {
    case .header(_, let title):
      let attrs: [NSAttributedString.Key: Any] = [.font: EmojiHeaderItemView.headerFont]
      let textWidth = ceil((title as NSString).size(withAttributes: attrs).width)
      return NSSize(width: max(60, textWidth + 18), height: 30)
    case .emoji:
      return NSSize(width: 36, height: 30)
    }
  }

  func scrubber(_ scrubber: NSScrubber, didSelectItemAt selectedIndex: Int) {
    guard !isUpdatingSelection, selectedIndex >= 0, selectedIndex < entries.count else { return }

    let entry = entries[selectedIndex]
    isUpdatingSelection = true
    scrubber.selectedIndex = -1
    isUpdatingSelection = false

    guard case .emoji(let emoji) = entry else { return }

    if let cellView = scrubber.itemViewForItem(at: selectedIndex) as? EmojiCellItemView {
      cellView.flashTapFeedback()
    }

    EmojiCatalog.shared.recordUsage(of: emoji)
    onSelectEmoji?(emoji)
  }
}

@MainActor
final class TypingBarController: NSObject {
  private static let categoryPopoverStackItemId = NSTouchBarItem.Identifier(
    "\(identifierPrefix).emoji.categoryPopover.stack"
  )

  let candidateIdentifiers: [NSTouchBarItem.Identifier] = [
    .typingEmojiToggle,
    .fixedSpaceSmall,
    .typingCollapse,
    .typingCandidates,
  ]

  let emojiIdentifiers: [NSTouchBarItem.Identifier] = [
    .emojiClose,
    .emojiCategoryPopover,
    .emojiScrubber,
  ]

  var onOpenEmojiPicker: (() -> Void)?
  var onCloseEmojiPicker: (() -> Void)?
  var onCollapseTypingBar: (() -> Void)?
  var onSelectCandidate: ((CandidateItem) -> Void)?
  var onSelectEmoji: ((String) -> Void)?

  private var useGlassStyle = true
  private var activeCategoryId = "EMFEmojiCategoryRecents"
  private var categoryButtonsById: [String: TypingActionButton] = [:]

  private let emojiToggleButton: TypingActionButton
  private let collapseButton: TypingActionButton
  private let candidateBarView = TypingCandidateBarView()

  private let emojiCloseButton: TypingActionButton
  private let categoryTriggerButton: TypingActionButton
  private let emojiScrubberController = EmojiScrubberController()
  private let categoryStackView = NSStackView()

  private let emojiToggleItem: NSCustomTouchBarItem
  private let collapseItem: NSCustomTouchBarItem
  private let candidatesItem: NSCustomTouchBarItem
  private let emojiCloseItem: NSCustomTouchBarItem
  private let categoryPopoverItem: NSPopoverTouchBarItem
  private let emojiScrubberItem: NSCustomTouchBarItem

  override init() {
    emojiToggleButton = TypingActionButton(
      symbolName: "face.smiling",
      preferredWidth: 40,
      pointSize: 15,
      glassStyle: true,
      accessibilityLabel: "Emoji Picker"
    )
    collapseButton = TypingActionButton(
      symbolName: "chevron.right",
      preferredWidth: 28,
      pointSize: 13.5,
      glassStyle: true,
      accessibilityLabel: "Collapse Typing Suggestions"
    )
    emojiCloseButton = TypingActionButton(
      symbolName: "xmark",
      preferredWidth: 36,
      pointSize: 13.5,
      lightSurfaceInClassicMode: true,
      glassStyle: true,
      accessibilityLabel: "Close Emoji Picker"
    )
    categoryTriggerButton = TypingActionButton(
      symbolName: "clock",
      secondarySymbolName: "chevron.right",
      preferredWidth: 54,
      pointSize: 14,
      glassStyle: true,
      accessibilityLabel: "Emoji Categories"
    )

    emojiToggleItem = NSCustomTouchBarItem(identifier: .typingEmojiToggle)
    collapseItem = NSCustomTouchBarItem(identifier: .typingCollapse)
    candidatesItem = NSCustomTouchBarItem(identifier: .typingCandidates)
    emojiCloseItem = NSCustomTouchBarItem(identifier: .emojiClose)
    categoryPopoverItem = NSPopoverTouchBarItem(identifier: .emojiCategoryPopover)
    emojiScrubberItem = NSCustomTouchBarItem(identifier: .emojiScrubber)

    super.init()

    emojiToggleItem.view = emojiToggleButton
    collapseItem.view = collapseButton
    candidatesItem.view = candidateBarView
    emojiCloseItem.view = emojiCloseButton
    emojiScrubberItem.view = emojiScrubberController.scrubber

    categoryPopoverItem.showsCloseButton = true
    categoryPopoverItem.collapsedRepresentation = categoryTriggerButton

    let popoverBar = NSTouchBar()
    let popoverCategoriesItem = NSCustomTouchBarItem(identifier: Self.categoryPopoverStackItemId)
    categoryStackView.orientation = .horizontal
    categoryStackView.alignment = .centerY
    categoryStackView.spacing = 6
    popoverCategoriesItem.view = categoryStackView
    popoverBar.templateItems = [popoverCategoriesItem]
    popoverBar.defaultItemIdentifiers = [Self.categoryPopoverStackItemId]
    categoryPopoverItem.popoverTouchBar = popoverBar

    emojiToggleButton.onTap = { [weak self] in
      self?.onOpenEmojiPicker?()
    }
    collapseButton.onTap = { [weak self] in
      self?.onCollapseTypingBar?()
    }
    emojiCloseButton.onTap = { [weak self] in
      self?.onCloseEmojiPicker?()
    }
    categoryTriggerButton.onTap = { [weak self] in
      self?.categoryPopoverItem.showPopover(nil)
    }
    candidateBarView.onSelectCandidate = { [weak self] candidate in
      self?.onSelectCandidate?(candidate)
    }
    emojiScrubberController.onSelectEmoji = { [weak self] emoji in
      self?.onSelectEmoji?(emoji)
    }

    rebuildCategoryPopoverButtons()
  }

  func makeItem(for identifier: NSTouchBarItem.Identifier) -> NSTouchBarItem? {
    switch identifier {
    case .typingEmojiToggle:
      return emojiToggleItem
    case .typingCollapse:
      return collapseItem
    case .typingCandidates:
      return candidatesItem
    case .emojiClose:
      return emojiCloseItem
    case .emojiCategoryPopover:
      return categoryPopoverItem
    case .emojiScrubber:
      return emojiScrubberItem
    default:
      return nil
    }
  }

  func updateCandidates(_ candidates: [CandidateItem]) {
    candidateBarView.update(candidates: candidates, glassStyle: useGlassStyle)
  }

  func prepareEmojiBar() {
    emojiScrubberController.reloadCatalog(refreshRecents: true)
    rebuildCategoryPopoverButtons()
    activeCategoryId = emojiScrubberController.categories.first?.id ?? "EMFEmojiCategoryRecents"
    if let firstSymbol = emojiScrubberController.categories.first?.symbol {
      categoryTriggerButton.setSymbol(firstSymbol)
    } else {
      categoryTriggerButton.setSymbol("clock")
    }
    syncCategorySelectionHighlight()
    emojiScrubberController.scrollToStart()
  }

  func updateGlassStyle(_ enabled: Bool) {
    useGlassStyle = enabled
    emojiToggleButton.setGlassStyle(enabled)
    collapseButton.setGlassStyle(enabled)
    candidateBarView.setGlassStyle(enabled)
    emojiCloseButton.setGlassStyle(enabled)
    categoryTriggerButton.setGlassStyle(enabled)
    for button in categoryButtonsById.values {
      button.setGlassStyle(enabled)
    }
  }

  private func rebuildCategoryPopoverButtons() {
    for subview in categoryStackView.arrangedSubviews {
      categoryStackView.removeArrangedSubview(subview)
      subview.removeFromSuperview()
    }
    categoryButtonsById.removeAll()

    for category in emojiScrubberController.categories {
      let button = TypingActionButton(
        symbolName: category.symbol,
        preferredWidth: 42,
        pointSize: 14,
        glassStyle: useGlassStyle,
        accessibilityLabel: category.name
      )
      button.isSelected = (category.id == activeCategoryId)
      button.onTap = { [weak self] in
        guard let self else { return }
        self.activeCategoryId = category.id
        self.categoryTriggerButton.setSymbol(category.symbol)
        self.syncCategorySelectionHighlight()
        self.emojiScrubberController.scrollToCategory(id: category.id)
        self.categoryPopoverItem.dismissPopover(nil)
      }
      categoryButtonsById[category.id] = button
      categoryStackView.addArrangedSubview(button)
    }
  }

  private func syncCategorySelectionHighlight() {
    for (id, button) in categoryButtonsById {
      button.isSelected = (id == activeCategoryId)
    }
  }
}
