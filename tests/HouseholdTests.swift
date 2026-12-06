import Foundation

@main
struct HouseholdTests {
    static func main() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true)
        defer { try? FileManager.default.removeItem(at:directory) }
        let path = directory.appendingPathComponent("journal.json")
        let meal: [String:Any] = ["id":"lunch","name":"Lunch","date":"2026-12-06","items":[]]
        let old: [String:Any] = ["version":1,"products":[],"revision":"old","meals":[meal],"phoneReceipts":["receipt"],
                                  "goals":["kcal":2000,"protein":90],"templates":[["id":"t"]],"workouts":[["id":"w"]],
                                  "weights":[["id":"2026-12-06","kg":70]]]
        try JSONSerialization.data(withJSONObject:old).write(to:path)
        let journal = HouseholdJournal(path)
        let migrated = try journal.load("default")!
        for key in old.keys {
            precondition((old[key] as! NSObject).isEqual(migrated[key]))
        }
        _ = try journal.nameProfile("Sister",existing:"default")
        let other = try journal.nameProfile("Boyfriend",existing:nil)
        let a = try journal.load("default")!, b = try journal.load(other)!
        precondition((b["meals"] as! [Any]).isEmpty && b["weights"] == nil && b["workouts"] == nil && b["goals"] == nil)
        let food: [String:Any] = ["id":"oats","name":"Oats","kcal":350,"protein":10,"carbs":60,"fat":5,"price":2,"pack":500]
        var change = a
        change["products"] = [food]
        _ = try journal.saveJournal(["state":change,"baseRevision":a["revision"]!])
        let stale = try journal.saveJournal(["profileId":other,"state":b,"baseRevision":b["revision"]!])
        var fresh = stale["conflict"] as! [String:Any]
        precondition(fresh["profileId"] as? String == other && (fresh["meals"] as! [Any]).isEmpty)
        precondition((fresh["products"] as! [[String:Any]])[0]["id"] as? String == "oats")
        fresh["weights"] = [["id":"2026-12-06","kg":86]]
        _ = try journal.saveJournal(["state":fresh,"profileId":other,"baseRevision":fresh["revision"]!])
        let nativeID = UUID().uuidString
        _ = try journal.acceptPhoneMeals(["meals":[["id":nativeID,"name":"Native meal","date":"2026-12-06","items":[]]]])
        let restart = HouseholdJournal(path)
        let first = try restart.load("default")!, second = try restart.load(other)!
        precondition((first["meals"] as! [Any]).count == 2 && (second["meals"] as! [Any]).isEmpty)
        precondition((first["weights"] as! [[String:Any]])[0]["kg"] as? Int == 70)
        precondition((second["weights"] as! [[String:Any]])[0]["kg"] as? Int == 86)
        print("Mac household migration, scoped conflict, shared library, native sync and restart passed.")
    }
}
