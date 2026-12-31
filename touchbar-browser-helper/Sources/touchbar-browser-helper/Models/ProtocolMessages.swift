//
//  ProtocolMessages.swift
//  touchbar-browser-helper
//

import Foundation

struct IncomingMessage: Decodable, Sendable {
  let type: String?
  let layout: [ComponentSpec]?
  let name: String?
  let values: ComponentUpdateValues?
  let autoPresent: Bool?
  let replaceNative: Bool?
  let fullWidth: Bool?
  let glassStyle: Bool?
  let textBeforeCursor: String?
  let currentWord: String?
  let languageHint: String?
  let emojiOnly: Bool?
}

struct ScrubberItemSpec: Decodable, Equatable, Sendable {
  let id: String
  let label: String
  let symbol: String?
  let favicon: String?
  let active: Bool?
}

struct SegmentSpec: Decodable, Equatable, Sendable {
  let name: String
  let label: String?
  let symbol: String?
  let icon: String?
  let enabled: Bool?
  let width: Double?
}

struct ComponentSpec: Decodable, Sendable {
  let type: String?
  let name: String?
  let label: String?
  let icon: String?
  let symbol: String?
  let color: String?
  let bezelColor: String?
  let enabled: Bool?
  let width: Double?
  let value: Double?
  let duration: Double?
  let size: String?
  let items: [ScrubberItemSpec]?
  let selectedIndex: Int?
  let popoverItems: [ComponentSpec]?
  let segments: [SegmentSpec]?
}

struct ComponentUpdateValues: Decodable, Sendable {
  let label: String?
  let icon: String?
  let symbol: String?
  let color: String?
  let bezelColor: String?
  let enabled: Bool?
  let value: Double?
  let duration: Double?
  let items: [ScrubberItemSpec]?
  let selectedIndex: Int?
}

struct PingResponse: Encodable, Sendable {
  let type: String
  let success: Bool
  let value: String
  let protocolVersion: Int
  let platform: String
  let capabilities: [String]

  init(
    type: String = "ping",
    success: Bool = true,
    value: String = "pong",
    protocolVersion: Int = 1,
    platform: String = "macos",
    capabilities: [String] = [
      "tabs",
      "media",
      "typing",
      "emoji",
      "replace_native",
      "full_width",
      "glass_style",
    ]
  ) {
    self.type = type
    self.success = success
    self.value = value
    self.protocolVersion = protocolVersion
    self.platform = platform
    self.capabilities = capabilities
  }
}

struct ErrorResponse: Encodable, Sendable {
  let type: String
  let success: Bool
  let message: String

  init(type: String, success: Bool = false, message: String) {
    self.type = type
    self.success = success
    self.message = message
  }
}

struct ButtonActionMessage: Encodable, Sendable {
  let type: String
  let target: String
  let name: String

  init(type: String = "action", target: String = "button", name: String) {
    self.type = type
    self.target = target
    self.name = name
  }
}

struct SliderActionMessage: Encodable, Sendable {
  let type: String
  let target: String
  let name: String
  let value: Double

  init(type: String = "action", target: String = "slider", name: String, value: Double) {
    self.type = type
    self.target = target
    self.name = name
    self.value = value
  }
}

struct ScrubberActionMessage: Encodable, Sendable {
  let type: String
  let target: String
  let name: String
  let index: Int
  let itemId: String

  init(
    type: String = "action",
    target: String = "scrubber",
    name: String,
    index: Int,
    itemId: String
  ) {
    self.type = type
    self.target = target
    self.name = name
    self.index = index
    self.itemId = itemId
  }
}

struct TypingActionMessage: Encodable, Sendable {
  let type: String
  let action: String
  let text: String
  let replaceLength: Int

  init(
    type: String = "typing_action",
    action: String,
    text: String,
    replaceLength: Int
  ) {
    self.type = type
    self.action = action
    self.text = text
    self.replaceLength = replaceLength
  }
}

struct TypingModeMessage: Encodable, Sendable {
  let type: String
  let mode: String

  init(
    type: String = "typing_mode",
    mode: String
  ) {
    self.type = type
    self.mode = mode
  }
}
