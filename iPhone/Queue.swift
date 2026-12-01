import Foundation
import SwiftUI
import CryptoKit
import Security
import Darwin
#if os(iOS)
import BackgroundTasks
#endif

struct PhoneError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

struct Invitation: Identifiable {
    let id = UUID()
    let address: URL
    let pin: String
    let code: String

    init(_ url: URL) throws {
        let parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        func field(_ name: String) -> String? { parts?.queryItems?.first { $0.name == name }?.value }
        guard url.scheme == "portionjournal", url.host == "pair",
              let raw = field("address"), let address = URL(string:raw), let host = address.host,
              raw == "https://\(host):8742", let pin = field("pin"), let code = field("code"),
              pin.range(of:"^[A-Fa-f0-9]{64}$",options:.regularExpression) != nil,
              code.range(of:"^[0-9]{8}$",options:.regularExpression) != nil else {
            throw PhoneError("Scan the iPhone pairing code shown by Portion on your computer.")
        }
        let bytes = host.split(separator:".").compactMap { UInt8($0) }
        guard bytes.count == 4, bytes.map({String($0)}).joined(separator:".") == host,
              bytes[0] == 10 || bytes[0] == 172 && (16...31).contains(bytes[1]) || bytes[0] == 192 && bytes[1] == 168
        else { throw PhoneError("Pair with a computer on your private network.") }
        self.address = address
        self.pin = pin.uppercased()
        self.code = code
    }
}

struct MacConnection: Codable {
    let address: URL
    let pin: String
    let token: String
    let journalID: String
}

private final class PinnedTLS: NSObject, URLSessionDelegate, URLSessionTaskDelegate {
    let pin: String
    init(_ pin: String) { self.pin = pin }
    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              let certificate = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first else {
            completionHandler(.cancelAuthenticationChallenge,nil); return
        }
        let digest = SHA256.hash(data:SecCertificateCopyData(certificate) as Data)
        let actual = digest.map { String(format:"%02X",$0) }.joined()
        if actual == pin { completionHandler(.useCredential,URLCredential(trust:trust)) }
        else { completionHandler(.cancelAuthenticationChallenge,nil) }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private func post(_ host: URL, pin: String, path: String, token: String? = nil, body: [String:Any]) async throws -> [String:Any] {
    var request = URLRequest(url:host.appendingPathComponent(path))
    request.httpMethod = "POST"
    request.setValue(host.absoluteString,forHTTPHeaderField:"Origin")
    request.setValue("application/json",forHTTPHeaderField:"Content-Type")
    if let token { request.setValue("Bearer "+token,forHTTPHeaderField:"Authorization") }
    request.httpBody = try JSONSerialization.data(withJSONObject:body)
    let config = URLSessionConfiguration.ephemeral
    config.allowsCellularAccess = false
    config.timeoutIntervalForRequest = 10
    config.timeoutIntervalForResource = 20
    let session = URLSession(configuration:config,delegate:PinnedTLS(pin),delegateQueue:nil)
    defer { session.finishTasksAndInvalidate() }
    let (data,response) = try await session.data(for:request)
    let json = (try? JSONSerialization.jsonObject(with:data)) as? [String:Any]
    guard (response as? HTTPURLResponse)?.statusCode == 200, let json else {
        throw PhoneError(json?["error"] as? String ?? "The computer could not complete the request.")
    }
    return json
}

// Preserve every product field, including reference nutrients and fields added by future Mac versions.
struct CachedFood: Codable, Identifiable {
    let id: String
    let name: String
    let snapshot: Data
    init(_ product: [String:Any]) throws {
        guard let id = product["id"] as? String, let name = product["name"] as? String else {
            throw PhoneError("The computer returned an unreadable product.")
        }
        self.id = id
        self.name = name
        snapshot = try JSONSerialization.data(withJSONObject:product)
    }
}
struct PhoneIngredient: Codable, Identifiable {
    var id: String { food.id }
    let food: CachedFood
    let grams: Double
}
struct QueuedMeal: Codable, Identifiable {
    let id: UUID
    let name: String
    let date: String
    let items: [PhoneIngredient]
    func payload() throws -> [String:Any] {
        let rows: [[String:Any]] = try items.map {
            ["product":try JSONSerialization.jsonObject(with:$0.food.snapshot), "grams":$0.grams]
        }
        return ["id":id.uuidString,"name":name,"date":date,"items":rows]
    }
}
struct PhoneState: Codable {
    var mac: MacConnection?
    var products: [CachedFood] = []
    var meals: [QueuedMeal] = []
}

@MainActor final class MealQueue: ObservableObject {
    static let shared = MealQueue()
    static let refreshID = "local.portion.meals.refresh"
    @Published private(set) var state = PhoneState()
    @Published private(set) var busy = false
    @Published var status = ""
    private let file: URL
    private var storageError: Error?

    init(directory: URL = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("PortionPhone")) {
        file = directory.appendingPathComponent("queue.json")
        do {
            try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true)
            var directoryURL = directory
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try directoryURL.setResourceValues(values)
            do { state = try JSONDecoder().decode(PhoneState.self,from:Data(contentsOf:file)) }
            catch let e as CocoaError where e.code == .fileReadNoSuchFile { /* first launch */ }
        } catch { storageError = error; status = "Could not open the saved queue. " + error.localizedDescription }
    }

    private func persist(_ next: PhoneState) throws {
        if let storageError { throw storageError }
        try JSONEncoder().encode(next).write(to:file,options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
        state = next
    }

    func pair(_ invitation: Invitation) async throws {
        guard !busy else { throw PhoneError("A sync is running. Try pairing again in a moment.") }
        if let storageError { throw storageError }
        busy = true
        defer { busy = false }
        let result = try await post(invitation.address,pin:invitation.pin,path:"iphone/pair",body:["code":invitation.code])
        guard let token = result["token"] as? String, let journalID = result["journalID"] as? String else {
            throw PhoneError("Pairing failed. Restart sharing to get a new code.")
        }
        if !state.meals.isEmpty && state.mac?.journalID != journalID {
            throw PhoneError("Your queued meals belong to a different computer. Pair with their original computer to sync them.")
        }
        var next = state
        if next.mac?.journalID != journalID { next.products = [] }
        next.mac = MacConnection(address:invitation.address,pin:invitation.pin,token:token,journalID:journalID)
        try persist(next)
    }

    func enqueue(name: String, date: Date, items: [PhoneIngredient]) throws {
        let title = name.trimmingCharacters(in:.whitespacesAndNewlines)
        guard state.mac != nil, !title.isEmpty, !items.isEmpty,
              items.allSatisfy({ (0.01...100000).contains($0.grams) }) else {
            throw PhoneError("Choose ingredients, enter their weights, and name the meal.")
        }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier:"en_US_POSIX")
        formatter.calendar = Calendar(identifier:.gregorian)
        formatter.dateFormat = "yyyy-MM-dd"
        var next = state
        next.meals.append(QueuedMeal(id:UUID(),name:title,date:formatter.string(from:date),items:items))
        try persist(next)
        scheduleRetry()
    }

    func scheduleRetry() {
        #if os(iOS)
        guard !state.meals.isEmpty else { return }
        let request = BGAppRefreshTaskRequest(identifier:Self.refreshID)
        request.earliestBeginDate = Date(timeIntervalSinceNow:15*60)
        try? BGTaskScheduler.shared.submit(request)
        #endif
    }

    func sync() async throws {
        if let storageError { throw storageError }
        guard let mac = state.mac else { throw PhoneError("Pair with Portion on your computer first.") }
        guard !busy else { throw PhoneError("Portion is already syncing.") }
        busy = true
        defer { busy = false }
        repeat {
            try Task.checkCancellation()
            let batch = Array(state.meals.prefix(20))
            let response = try await post(mac.address,pin:mac.pin,path:"iphone/sync",token:mac.token,
                                          body:["meals":try batch.map { try $0.payload() }])
            guard let result = response["value"] as? [String:Any],
                  let ids = result["accepted"] as? [String], Set(ids) == Set(batch.map { $0.id.uuidString }),
                  let foods = result["products"] as? [[String:Any]] else {
                throw PhoneError("The computer did not confirm these meals. They remain queued.")
            }
            var next = state
            let accepted = Set(ids)
            next.meals.removeAll { accepted.contains($0.id.uuidString) }
            next.products = try foods.map(CachedFood.init)
            try persist(next)
        } while !state.meals.isEmpty
        status = "Up to date"
    }
}
