import AppKit
import Foundation
import NaturalLanguage

struct CandidateItem: Equatable, Sendable {
  let displayText: String
  let insertText: String
  let replaceLength: Int
  let kind: String
}

@MainActor
final class TextSuggestionEngine {
  static let shared = TextSuggestionEngine()

  private static let maxWordCandidates = 3
  private static let maxTotalCandidates = 4

  private static let vietnameseDiacritics = CharacterSet(
    charactersIn:
      "ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ"
      + "ĂÂĐÊÔƠƯÀÁẢÃẠẰẮẲẴẶẦẤẨẪẬÈÉẺẼẸỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌỒỐỔỖỘỜỚỞỠỢÙÚỦŨỤỪỨỬỮỰỲÝỶỸỴ"
  )

  private static let commonVietnameseAsciiWords: Set<String> = [
    "xin", "cam", "chao", "minh", "khong", "duoc", "nhung", "nguoi",
    "hom", "nay", "nha", "nhe", "anh", "chi", "em", "oi",
    "ban", "cung", "vay", "roi",
  ]

  private static let trailingWordRegex = try? NSRegularExpression(
    pattern: "([\\p{L}\\p{M}\\p{N}'’-]+)$",
    options: []
  )

  private var lastDetectedLanguage: String
  private let spellTag: Int
  private lazy var languageRecognizer: NLLanguageRecognizer = {
    let recognizer = NLLanguageRecognizer()
    recognizer.languageConstraints = [.english, .vietnamese]
    return recognizer
  }()

  private init() {
    let preferred = Locale.preferredLanguages.first?.lowercased() ?? "en"
    self.lastDetectedLanguage = preferred.hasPrefix("vi") ? "vi" : "en"
    self.spellTag = NSSpellChecker.uniqueSpellDocumentTag()
  }

  func detectLanguage(text: String, hint: String?) -> String {
    if text.unicodeScalars.contains(where: { Self.vietnameseDiacritics.contains($0) }) {
      return "vi"
    }

    let tokens = text
      .lowercased()
      .split { !$0.isLetter && !$0.isNumber }
      .map(String.init)
    if tokens.count >= 2 && tokens.contains(where: { Self.commonVietnameseAsciiWords.contains($0) }) {
      return "vi"
    }

    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if !trimmed.isEmpty {
      languageRecognizer.reset()
      languageRecognizer.processString(trimmed)
      let hypotheses = languageRecognizer.languageHypotheses(withMaximum: 2)
      let viScore = hypotheses[.vietnamese] ?? 0
      let enScore = hypotheses[.english] ?? 0
      if viScore >= 0.45 && viScore >= enScore {
        return "vi"
      }
      if enScore >= 0.45 && enScore > viScore {
        return "en"
      }
    }

    if hint?.lowercased().hasPrefix("vi") == true {
      return "vi"
    }
    return lastDetectedLanguage
  }

  func candidates(
    textBeforeCursor: String,
    currentWord: String,
    languageHint: String?
  ) -> [CandidateItem] {
    let trimmed = textBeforeCursor.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty && currentWord.isEmpty {
      let starterLang = detectLanguage(text: "", hint: languageHint)
      lastDetectedLanguage = starterLang
      return starterCandidates(for: starterLang)
    }

    let lang = detectLanguage(text: textBeforeCursor, hint: languageHint)
    lastDetectedLanguage = lang

    let spellChecker = NSSpellChecker.shared
    let nsText = textBeforeCursor as NSString

    if currentWord.isEmpty {
      return nextWordCandidates(
        textBeforeCursor: textBeforeCursor,
        nsText: nsText,
        language: lang,
        spellChecker: spellChecker
      )
    }

    return partialWordCandidates(
      textBeforeCursor: textBeforeCursor,
      nsText: nsText,
      currentWord: currentWord,
      language: lang,
      spellChecker: spellChecker
    )
  }

  private func nextWordCandidates(
    textBeforeCursor: String,
    nsText: NSString,
    language: String,
    spellChecker: NSSpellChecker
  ) -> [CandidateItem] {
    var result: [CandidateItem] = []

    if textBeforeCursor.hasSuffix(" ") || textBeforeCursor.hasSuffix("\u{00A0}") {
      let range = NSRange(location: nsText.length, length: 0)
      let completions = spellChecker.completions(
        forPartialWordRange: range,
        in: textBeforeCursor,
        language: language,
        inSpellDocumentWithTag: spellTag
      ) ?? []

      var seen = Set<String>()
      for word in completions {
        let clean = word.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, seen.insert(clean).inserted else { continue }
        result.append(
          CandidateItem(
            displayText: clean,
            insertText: "\(clean) ",
            replaceLength: 0,
            kind: "word"
          )
        )
        if result.count >= Self.maxWordCandidates {
          break
        }
      }

      if let prevWord = extractLastWord(beforeTrailingWhitespaceIn: textBeforeCursor),
         prevWord.count >= 3,
         result.count < Self.maxTotalCandidates,
         let emoji = EmojiCatalog.shared.search(query: prevWord, language: language, limit: 1).first {
        result.append(
          CandidateItem(
            displayText: emoji,
            insertText: "\(emoji) ",
            replaceLength: 0,
            kind: "emoji"
          )
        )
      }
    }

    if result.isEmpty {
      return starterCandidates(for: language)
    }
    return result
  }

  private func partialWordCandidates(
    textBeforeCursor: String,
    nsText: NSString,
    currentWord: String,
    language: String,
    spellChecker: NSSpellChecker
  ) -> [CandidateItem] {
    let wordUtf16Len = (currentWord as NSString).length
    let safeLocation = max(0, nsText.length - wordUtf16Len)
    let safeLength = min(wordUtf16Len, nsText.length)
    let wordRange = NSRange(location: safeLocation, length: safeLength)

    var collected: [String] = []
    var seen = Set<String>()

    func appendWords(_ words: [String]?) {
      guard let words else { return }
      for raw in words {
        let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, seen.insert(clean).inserted else { continue }
        collected.append(clean)
      }
    }

    appendWords(
      spellChecker.completions(
        forPartialWordRange: wordRange,
        in: textBeforeCursor,
        language: language,
        inSpellDocumentWithTag: spellTag
      )
    )

    if collected.count < Self.maxWordCandidates {
      if let correction = spellChecker.correction(
        forWordRange: wordRange,
        in: textBeforeCursor,
        language: language,
        inSpellDocumentWithTag: spellTag
      ) {
        appendWords([correction])
      }

      appendWords(
        spellChecker.guesses(
          forWordRange: wordRange,
          in: textBeforeCursor,
          language: language,
          inSpellDocumentWithTag: spellTag
        )
      )

      if collected.isEmpty {
        let alternateLanguage = (language == "en") ? "vi" : "en"
        appendWords(
          spellChecker.completions(
            forPartialWordRange: wordRange,
            in: textBeforeCursor,
            language: alternateLanguage,
            inSpellDocumentWithTag: spellTag
          )
        )
      }
    }

    let hasDifferentSuggestion = collected.contains { $0 != currentWord }
    let filteredWords = collected.filter { word in
      if hasDifferentSuggestion && word == currentWord {
        return false
      }
      return true
    }

    var result: [CandidateItem] = filteredWords
      .prefix(Self.maxWordCandidates)
      .map { word in
        CandidateItem(
          displayText: word,
          insertText: "\(word) ",
          replaceLength: safeLength,
          kind: "word"
        )
      }

    if currentWord.count >= 3,
       result.count < Self.maxTotalCandidates,
       let emoji = EmojiCatalog.shared.search(query: currentWord, language: language, limit: 1).first {
      result.append(
        CandidateItem(
          displayText: emoji,
          insertText: emoji,
          replaceLength: safeLength,
          kind: "emoji"
        )
      )
    }

    return result
  }

  private func extractLastWord(beforeTrailingWhitespaceIn text: String) -> String? {
    let trimmedEnd = text.replacingOccurrences(
      of: "\\s+$",
      with: "",
      options: .regularExpression
    )
    guard !trimmedEnd.isEmpty, let regex = Self.trailingWordRegex else { return nil }
    let ns = trimmedEnd as NSString
    let fullRange = NSRange(location: 0, length: ns.length)
    guard let match = regex.firstMatch(in: trimmedEnd, options: [], range: fullRange),
          match.numberOfRanges > 1 else {
      return nil
    }
    return ns.substring(with: match.range(at: 1))
  }

  private func starterCandidates(for language: String) -> [CandidateItem] {
    let starters = (language == "vi") ? ["Em", "Anh", "Chị"] : ["I", "The", "Thanks"]
    return starters.map { word in
      CandidateItem(
        displayText: word,
        insertText: "\(word) ",
        replaceLength: 0,
        kind: "word"
      )
    }
  }
}
