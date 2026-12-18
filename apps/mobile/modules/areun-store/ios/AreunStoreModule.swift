import ExpoModulesCore
import Foundation
import StoreKit

private enum StoreFailure: Error { case inactive, invalid, notApproved }
private let appID = "ai.areun.mobile"
private let memorySKU = "memory.30d.v1"
private let products: Set<String> = [
  "crown.1000.v1", "crown.5000.v1", "crown.10000.v1", "crown.30000.v1", "crown.50000.v1", memorySKU
]

// 세션이 명시적으로 열린 동안만 관찰한다. 모듈 생성과 앱 시작 시에는 StoreKit을 호출하지 않는다.
private actor StoreObserver {
  private var session: String?
  private var bindings = Set<UUID>()
  private var listener: Task<Void, Never>?
  private var verified = [String: StoreKit.Transaction]()

  func stop(_ key: String? = nil) {
    if let key, key != session { return }
    listener?.cancel()
    listener = nil
    bindings.removeAll()
    verified.removeAll()
    session = nil
  }

  func start(_ key: String, _ tokens: [String], emit: @escaping @Sendable ([String: String]) -> Void) throws {
    stop()
    guard Bundle.main.bundleIdentifier == appID, UUID(uuidString: key) != nil,
          tokens.count <= 100 else { throw StoreFailure.inactive }
    let valid = Set(tokens.compactMap(UUID.init(uuidString:)))
    guard valid.count == tokens.count else { throw StoreFailure.invalid }
    bindings = valid
    session = key
    listener = Task { [weak self] in
      for await receipt in StoreKit.Transaction.updates {
        guard !Task.isCancelled else { break }
        if let event = await self?.accept(receipt, key), !Task.isCancelled { emit(event) }
      }
    }
  }

  private func accept(_ result: VerificationResult<StoreKit.Transaction>, _ key: String) -> [String: String]? {
    guard key == session, case .verified(let tx) = result,
          tx.appBundleID == appID, tx.environment == .production || tx.environment == .sandbox,
          let binding = tx.appAccountToken, bindings.contains(binding), products.contains(tx.productID),
          tx.productType == (tx.productID == memorySKU ? .nonRenewable : .consumable),
          tx.purchasedQuantity == 1 else { return nil }
    let id = String(tx.id)
    if tx.revocationDate != nil {
      verified.removeValue(forKey: id)
    } else {
      verified[id] = tx
    }
    return ["session": key, "transactionId": id, "binding": binding.uuidString.lowercased(),
            "sku": tx.productID, "proof": result.jwsRepresentation, "state": tx.revocationDate == nil ? "purchased" : "revoked"]
  }

  func unfinished(_ key: String) async throws -> [[String: String]] {
    guard session == key else { throw StoreFailure.inactive }
    var rows = [[String: String]]()
    for await receipt in StoreKit.Transaction.unfinished {
      guard session == key else { throw StoreFailure.inactive }
      if let event = accept(receipt, key) { rows.append(event) }
    }
    guard session == key else { throw StoreFailure.inactive }
    return rows
  }

  func catalog(_ key: String) async throws -> [[String: String]] {
    guard session == key else { throw StoreFailure.inactive }
    let result = try await Product.products(for: products)
    guard session == key else { throw StoreFailure.inactive }
    return result.compactMap { item in
      guard item.priceFormatStyle.currencyCode == "KRW",
            item.type == (item.id == memorySKU ? .nonRenewable : .consumable) else { return nil }
      return ["sku": item.id, "currency": "KRW", "displayPrice": item.displayPrice,
              "won": NSDecimalNumber(decimal: item.price).stringValue]
    }
  }

  func purchase(_ key: String, _ sku: String, _ binding: String, _ won: String) async throws -> [String: String] {
    guard key == session, products.contains(sku), let token = UUID(uuidString: binding),
          bindings.contains(token), let item = try await Product.products(for: [sku]).first,
          item.id == sku, item.type == (sku == memorySKU ? .nonRenewable : .consumable),
          item.priceFormatStyle.currencyCode == "KRW", NSDecimalNumber(decimal: item.price).stringValue == won,
          key == session else { throw StoreFailure.invalid }
    switch try await item.purchase(options: [.appAccountToken(token)]) {
    case .success(let result):
      guard let event = accept(result, key), event["sku"] == sku, event["binding"] == binding else {
        throw StoreFailure.notApproved
      }
      return event
    case .userCancelled: return ["state": "cancelled"]
    case .pending: return ["state": "pending"]
    @unknown default: throw StoreFailure.invalid
    }
  }

  func finish(_ key: String, _ id: String, _ binding: String, _ sku: String, _ action: String) async throws {
    guard session == key, action == "apple_finish", let tx = verified[id], tx.productID == sku,
          let token = UUID(uuidString: binding), token == tx.appAccountToken, bindings.contains(token),
          tx.revocationDate == nil else { throw StoreFailure.notApproved }
    verified.removeValue(forKey: id)
    await tx.finish()
  }
}

public final class AreunStoreModule: Module {
  private let observer = StoreObserver()

  public func definition() -> ModuleDefinition {
    Name("AreunStore")
    Events("onStoreTransaction")

    AsyncFunction("activate") { [weak self] (key: String, tokens: [String]) async throws in
      guard let observer = self?.observer else { throw StoreFailure.inactive }
      try await observer.start(key, tokens) { [weak self] event in
        self?.sendEvent("onStoreTransaction", event)
      }
    }
    AsyncFunction("products") { (key: String) async throws -> [[String: String]] in
      try await self.observer.catalog(key)
    }
    AsyncFunction("unfinished") { (key: String) async throws -> [[String: String]] in
      try await self.observer.unfinished(key)
    }
    AsyncFunction("purchase") { (key: String, sku: String, binding: String, won: String) async throws -> [String: String] in
      try await self.observer.purchase(key, sku, binding, won)
    }
    AsyncFunction("finishApple") { (key: String, id: String, binding: String, sku: String, action: String) async throws in
      try await self.observer.finish(key, id, binding, sku, action)
    }
    AsyncFunction("deactivate") { (key: String) async in
      await self.observer.stop(key)
    }
    OnDestroy {
      let observer = self.observer
      Task { await observer.stop() }
    }
  }
}
