import CTouchBar
import Foundation

@MainActor
final class EmojiCatalog {
  struct Category: Equatable, Sendable {
    let id: String
    let name: String
    let symbol: String
    let emojis: [String]
  }

  static let shared = EmojiCatalog()

  private static let recentsCategoryId = "EMFEmojiCategoryRecents"
  private static let defaultsKey = "touchbar.recentEmojis"
  private static let maxStoredRecents = 24
  private static let maxDisplayedRecents = 30

  private var cachedBaseCategories: [Category]?
  private var localRecents: [String]

  private init() {
    self.localRecents = UserDefaults.standard.stringArray(forKey: Self.defaultsKey) ?? []
  }

  func categories(refreshRecents: Bool = false) -> [Category] {
    let baseCategories: [Category]
    if let existing = cachedBaseCategories, !refreshRecents {
      baseCategories = existing
    } else {
      let loaded = Self.loadNativeCategories()
      let resolved = loaded.isEmpty ? Self.fallbackCategories : loaded
      cachedBaseCategories = resolved
      baseCategories = resolved
    }

    var merged: [Category] = []
    var hasRecentsCategory = false

    for category in baseCategories {
      if category.id == Self.recentsCategoryId {
        hasRecentsCategory = true
        let combinedRecents = combinedRecentsList(nativeRecents: category.emojis)
        if !combinedRecents.isEmpty {
          merged.append(
            Category(
              id: category.id,
              name: category.name,
              symbol: category.symbol,
              emojis: combinedRecents
            )
          )
        }
      } else if !category.emojis.isEmpty {
        merged.append(category)
      }
    }

    if !hasRecentsCategory {
      let combinedRecents = combinedRecentsList(nativeRecents: [])
      if !combinedRecents.isEmpty {
        merged.insert(
          Category(
            id: Self.recentsCategoryId,
            name: "Frequently Used",
            symbol: Self.symbol(for: Self.recentsCategoryId),
            emojis: combinedRecents
          ),
          at: 0
        )
      }
    }

    return merged
  }

  func recordUsage(of emoji: String) {
    guard !emoji.isEmpty else { return }
    localRecents.removeAll { $0 == emoji }
    localRecents.insert(emoji, at: 0)
    if localRecents.count > Self.maxStoredRecents {
      localRecents = Array(localRecents.prefix(Self.maxStoredRecents))
    }
    UserDefaults.standard.set(localRecents, forKey: Self.defaultsKey)
  }

  func search(query: String, language: String, limit: Int = 1) -> [String] {
    let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
    guard trimmed.count >= 2, limit > 0 else { return [] }

    let normalizedLocale = language.lowercased().hasPrefix("vi") ? "vi" : "en"
    let rawMatches = TouchBarSearchEmojis(trimmed, normalizedLocale, UInt(limit))
    var seen = Set<String>()
    var unique: [String] = []
    for emoji in rawMatches where !emoji.isEmpty {
      if seen.insert(emoji).inserted {
        unique.append(emoji)
      }
    }
    return unique
  }

  private func combinedRecentsList(nativeRecents: [String]) -> [String] {
    var seen = Set<String>()
    var combined: [String] = []

    for emoji in localRecents where !emoji.isEmpty {
      if seen.insert(emoji).inserted {
        combined.append(emoji)
      }
    }
    for emoji in nativeRecents where !emoji.isEmpty {
      if seen.insert(emoji).inserted {
        combined.append(emoji)
      }
    }

    if combined.isEmpty {
      combined = Self.defaultStarterRecents
    }

    if combined.count > Self.maxDisplayedRecents {
      return Array(combined.prefix(Self.maxDisplayedRecents))
    }
    return combined
  }

  private static func loadNativeCategories() -> [Category] {
    let rawCategories = TouchBarLoadEmojiCategories()
    var parsed: [Category] = []
    parsed.reserveCapacity(rawCategories.count)

    for raw in rawCategories {
      guard let id = raw["id"] as? String, !id.isEmpty else { continue }
      let name = (raw["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
      let displayName = (name?.isEmpty == false) ? name! : id
      let emojis = (raw["emojis"] as? [String] ?? []).filter { !$0.isEmpty }
      guard !emojis.isEmpty || id == recentsCategoryId else { continue }

      parsed.append(
        Category(
          id: id,
          name: displayName,
          symbol: symbol(for: id),
          emojis: emojis
        )
      )
    }

    return parsed
  }

  private static func symbol(for categoryId: String) -> String {
    switch categoryId {
    case "EMFEmojiCategoryRecents":
      return "clock"
    case "EMFEmojiCategoryPeople":
      return "face.smiling"
    case "EMFEmojiCategoryNature":
      return "pawprint"
    case "EMFEmojiCategoryFoodAndDrink":
      return "fork.knife"
    case "EMFEmojiCategoryActivity":
      return "sportscourt"
    case "EMFEmojiCategoryTravelAndPlaces":
      return "car"
    case "EMFEmojiCategoryObjects":
      return "lightbulb"
    case "EMFEmojiCategorySymbols":
      return "heart"
    case "EMFEmojiCategoryFlags":
      return "flag"
    default:
      return "face.smiling"
    }
  }

  private static let defaultStarterRecents: [String] = [
    "😂", "❤️", "🥰", "😁", "😭", "👍", "🙏", "🔥", "✨", "🐧",
  ]

  private static let fallbackCategories: [Category] = [
    Category(
      id: "EMFEmojiCategoryRecents",
      name: "Frequently Used",
      symbol: "clock",
      emojis: defaultStarterRecents
    ),
    Category(
      id: "EMFEmojiCategoryPeople",
      name: "Smileys & People",
      symbol: "face.smiling",
      emojis: ["😀", "😃", "😄", "😁", "😅", "😂", "🤣", "😊", "😇", "🥰", "😍", "😘", "😜", "😎", "🥳", "😢", "😭", "😡", "🤔", "🙏", "👍", "👏", "🤝", "✌️"]
    ),
    Category(
      id: "EMFEmojiCategoryNature",
      name: "Animals & Nature",
      symbol: "pawprint",
      emojis: ["🐶", "🐱", "🐭", "🦊", "🐻", "🐼", "🐧", "🐣", "🦄", "🌸", "🌹", "🌻", "🌲", "🌈", "🔥", "✨", "❄️", "☀️", "🌙", "⭐️"]
    ),
    Category(
      id: "EMFEmojiCategoryFoodAndDrink",
      name: "Food & Drink",
      symbol: "fork.knife",
      emojis: ["🍎", "🍉", "🍓", "🍑", "🥑", "🍕", "🍔", "🍟", "🍜", "🍣", "🍰", "🍩", "☕️", "🍵", "🧋", "🍺"]
    ),
    Category(
      id: "EMFEmojiCategoryActivity",
      name: "Activity",
      symbol: "sportscourt",
      emojis: ["⚽️", "🏀", "🏈", "🎾", "🎮", "🎯", "🎲", "🎵", "🎸", "🎧", "🎨", "🏆"]
    ),
    Category(
      id: "EMFEmojiCategoryTravelAndPlaces",
      name: "Travel & Places",
      symbol: "car",
      emojis: ["🚗", "🚕", "✈️", "🚀", "🛸", "🏖️", "🏔️", "🏙️", "🏠", "🌍"]
    ),
    Category(
      id: "EMFEmojiCategoryObjects",
      name: "Objects",
      symbol: "lightbulb",
      emojis: ["⌚️", "📱", "💻", "⌨️", "📷", "💡", "🔑", "🎁", "🎉", "📌", "📝", "📚"]
    ),
    Category(
      id: "EMFEmojiCategorySymbols",
      name: "Symbols",
      symbol: "heart",
      emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "💕", "💯", "✅", "❌", "❗️", "❓", "💬"]
    ),
    Category(
      id: "EMFEmojiCategoryFlags",
      name: "Flags",
      symbol: "flag",
      emojis: ["🏳️", "🏁", "🇻🇳", "🇺🇸", "🇬🇧", "🇯🇵", "🇰🇷", "🇫🇷", "🇩🇪", "🇨🇦"]
    ),
  ]
}
