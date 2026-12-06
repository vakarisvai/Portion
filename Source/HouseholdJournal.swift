import Foundation

struct Failure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

// All operations are called on the desktop host's main queue.
final class HouseholdJournal {
    typealias Record = [String:Any]
    let url: URL
    private(set) var revision: String?
    init(_ url: URL) { self.url = url }

    private func personal(_ view: Record) -> Record {
        view.filter { !["version","products","revision","profiles","profileId","profileName"].contains($0.key) }
    }
    private func household(_ view: Record) -> Record {
        ["version":2, "products":view["products"] ?? [], "revision":view["revision"] ?? NSNull(),
         "profiles":["default":["name":"My profile","journal":personal(view)]]]
    }
    private func write(_ record: Record) throws {
        try JSONSerialization.data(withJSONObject:record).write(to:url,options:.atomic)
        revision = record["revision"] as? String
    }
    private func read() throws -> Record? {
        guard FileManager.default.fileExists(atPath:url.path) else { return nil }
        guard var record = try JSONSerialization.jsonObject(with:Data(contentsOf:url)) as? Record else {
            throw Failure("Could not read the journal.")
        }
        if record["version"] as? Int == 1 {
            try validate(record)
            record = household(record)
            try write(record)
        }
        guard record["version"] as? Int == 2, record["profiles"] is [String:Record] else {
            throw Failure("Unsupported household journal.")
        }
        revision = record["revision"] as? String
        return record
    }

    private func view(_ record: Record, _ profile: String) throws -> Record {
        guard let member = (record["profiles"] as? [String:Record])?[profile],
              let name = member["name"] as? String, var result = member["journal"] as? Record else {
            throw Failure("Unknown profile.")
        }
        result["version"] = 1
        result["products"] = record["products"]
        result["revision"] = record["revision"]
        result["profileId"] = profile
        result["profileName"] = name
        return result
    }
    func load(_ profile: String) throws -> Record? {
        guard let record = try read() else {
            guard profile == "default" else { throw Failure("Unknown profile.") }
            return nil
        }
        return try view(record,profile)
    }
    func profiles() throws -> [[String:String]] {
        guard let members = try read()?["profiles"] as? [String:Record] else { throw Failure("Open your journal first.") }
        return members.map { ["id":$0.key, "name":$0.value["name"] as? String ?? ""] }
    }
    func nameProfile(_ name: String, existing: String?) throws -> String {
        let trimmed = name.trimmingCharacters(in:.whitespacesAndNewlines)
        guard (1...60).contains(trimmed.count) else { throw Failure("Enter a profile name of up to 60 characters.") }
        guard var record = try read(), var members = record["profiles"] as? [String:Record] else {
            throw Failure("Open your journal first.")
        }
        let id = existing ?? UUID().uuidString.lowercased()
        if existing != nil && members[id] == nil { throw Failure("Unknown profile.") }
        guard !members.contains(where:{ $0.key != id && ($0.value["name"] as? String)?.caseInsensitiveCompare(trimmed) == .orderedSame }) else {
            throw Failure("Choose a different profile name.")
        }
        var member = members[id] ?? ["journal":["meals":[]]]
        member["name"] = trimmed
        members[id] = member
        record["profiles"] = members
        record["revision"] = UUID().uuidString
        try write(record)
        return id
    }

    private func validate(_ value: Record) throws {
        guard let products = value["products"] as? [Record], let meals = value["meals"] as? [Record],
              value["version"] as? Int == 1 else { throw Failure("Invalid journal.") }
        let validID = { (id: Any?) in
            guard let s = id as? String else { return false }
            return s.range(of:"^[A-Za-z0-9_-]{1,128}$",options:.regularExpression) != nil
        }
        func validProduct(_ product: [String:Any]) -> Bool {
            guard validID(product["id"]), product["name"] is String else { return false }
            guard product["fiber"] == nil || product["fiber"] is NSNull || product["fiber"] is NSNumber else { return false }
            return ["kcal","protein","carbs","fat","price","pack"].allSatisfy { product[$0] is NSNumber }
                && (product["gramsPerPiece"] == nil || product["gramsPerPiece"] is NSNull || product["gramsPerPiece"] is NSNumber)
        }
        guard products.allSatisfy(validProduct), meals.allSatisfy({ meal in
            guard validID(meal["id"]), meal["name"] is String, meal["date"] is String,
                  let items = meal["items"] as? [[String:Any]] else { return false }
            return items.allSatisfy { item in
                guard let product = item["product"] as? [String:Any] else { return false }
                return validProduct(product) && item["grams"] is NSNumber && (item["pieces"] == nil || item["pieces"] is NSNumber)
            }
        }) else { throw Failure("Invalid product or meal.") }
        if let goals = value["goals"] {
            guard let g = goals as? [String:Any], g["kcal"] is NSNumber, g["protein"] is NSNumber else { throw Failure("Invalid daily goals.") }
        }
    }

    func saveJournal(_ message: Record, accepting phoneIDs: [String] = []) throws -> Record {
        let profile = message["profileId"] as? String ?? "default"
        guard let state = message["state"] as? Record, (state["profileId"] as? String ?? "default") == profile else {
            throw Failure("Reopen the journal for this profile.")
        }
        try validate(state)
        var record = try read() ?? household(state)
        let current = try view(record,profile)
        if current["revision"] as? String != message["baseRevision"] as? String { return ["conflict":current] }
        var data = personal(state)
        data["phoneReceipts"] = (current["phoneReceipts"] as? [String] ?? []) + phoneIDs
        var members = record["profiles"] as! [String:Record]
        members[profile]?["journal"] = data
        record["products"] = state["products"]
        record["profiles"] = members
        record["revision"] = UUID().uuidString
        try write(record)
        return ["revision":record["revision"]!]
    }

    // Acknowledge and insert in the same journal write. A lost reply can be retried
    // even if the user has since edited or deleted the original meal on the Mac.
    func acceptPhoneMeals(_ message: [String:Any]) throws -> [String:Any] {
        guard let batch = message["meals"] as? [[String:Any]], batch.count <= 20,
              var current = try load("default"),
              let existing = current["meals"] as? [[String:Any]], let products = current["products"] as? [[String:Any]]
        else { throw Failure("Open your journal on the Mac and retry syncing.") }
        let ids = batch.compactMap { $0["id"] as? String }
        guard ids.count == batch.count, ids.allSatisfy({ UUID(uuidString:$0) != nil }), Set(ids).count == ids.count
        else { throw Failure("The phone sent an invalid meal ID.") }
        let accepted = Set(current["phoneReceipts"] as? [String] ?? [])
        let fresh = zip(batch,ids).filter { !accepted.contains($0.1) }
        if !fresh.isEmpty {
            let existingIDs = Set(existing.compactMap { $0["id"] as? String })
            guard fresh.allSatisfy({ !existingIDs.contains($0.1) }) else { throw Failure("A meal identifier already exists.") }
            current["meals"] = fresh.map { $0.0 }.reversed() + existing
            let result = try saveJournal(["state":current, "baseRevision":current["revision"] ?? NSNull()],
                                          accepting:fresh.map { $0.1 })
            guard let revision = result["revision"] else { throw Failure("Journal changed. Retry syncing.") }
            current["revision"] = revision
        }
        return ["accepted":ids, "products":products, "revision":current["revision"] ?? NSNull()]
    }

}
