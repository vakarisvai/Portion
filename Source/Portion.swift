import Cocoa
import WebKit
import Metal
import CoreImage

struct Failure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

let fm = FileManager.default
let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Portion")
let journal = support.appendingPathComponent("journal.json")

func save(_ data: Data, to path: URL) throws {
    try fm.createDirectory(at: support, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    try data.write(to: path, options: .atomic)
}

final class Model {
    var running: Process?

    func answer(system: String, question: String) throws -> String {
        let root = fm.homeDirectoryForCurrentUser.appendingPathComponent(".ollama/models")
        let manifest = root.appendingPathComponent("manifests/registry.ollama.ai/library/qwen3/8b")
        guard let data = try? Data(contentsOf: manifest),
              let json = try JSONSerialization.jsonObject(with: data) as? [String:Any],
              let layers = json["layers"] as? [[String:Any]],
              let digest = layers.first(where: { $0["mediaType"] as? String == "application/vnd.ollama.image.model" })?["digest"] as? String,
              digest.range(of: "^sha256:[a-f0-9]{64}$", options: .regularExpression) != nil
        else { throw Failure("The local Qwen3 8B model is missing. Restore it with ollama pull qwen3:8b.") }
        let blob = root.appendingPathComponent("blobs/" + digest.replacingOccurrences(of: ":", with: "-"))
        func clean(_ s: String) -> String { s.replacingOccurrences(of: "<|", with: "‹|") }
        let prompt = "<|im_start|>system\n" + clean(system) + "<|im_end|>\n<|im_start|>user\n" + clean(question) + "\n/no_think<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
        let file = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        guard fm.createFile(atPath: file.path, contents: Data(prompt.utf8), attributes: [.posixPermissions: 0o600]) else { throw Failure("Could not prepare the local question.") }
        defer { try? fm.removeItem(at: file) }
        let proc = Process(), out = Pipe()
        let locations = ["/opt/homebrew/bin/llama-completion", "/usr/local/bin/llama-completion"]
        guard let executable = locations.first(where: { fm.isExecutableFile(atPath: $0) }) else {
            throw Failure("Install the local AI runner with brew install llama.cpp.")
        }
        proc.executableURL = URL(fileURLWithPath: executable)
        let deviceArgs = MTLCreateSystemDefaultDevice()?.makeCommandQueue() == nil ? ["--device","none","--fit","off","--no-op-offload","--no-kv-offload"] : []
        proc.arguments = deviceArgs + ["-m",blob.path,"-f",file.path,"--offline","--no-conversation","--no-display-prompt","--no-warmup","--temp","0.15","-c","4096","-n","350"]
        proc.standardInput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice
        proc.standardOutput = out
        try proc.run()
        DispatchQueue.main.sync { self.running = proc }
        defer { DispatchQueue.main.sync { self.running = nil } }
        let result = out.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()
        let reply = String(decoding: result, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        guard proc.terminationStatus == 0, !reply.isEmpty else { throw Failure("Local inference stopped. Try a shorter question or free some memory and retry.") }
        return reply.replacingOccurrences(of: " [end of text]", with: "")
    }
}

// The bundled helper only operates on the clone containing the running app.
func runUpdate(_ action: String, revision: String) throws -> [String:String] {
    guard let helper = Bundle.main.url(forResource: "update", withExtension: "sh") else {
        throw Failure("The updater is missing. Rebuild Portion from its clone.")
    }
    let task = Process(), output = Pipe()
    task.executableURL = URL(fileURLWithPath: "/bin/sh")
    task.arguments = [helper.path, action, Bundle.main.bundleURL.path, revision]
    task.standardInput = FileHandle.nullDevice
    task.standardOutput = output
    task.standardError = output
    try task.run()
    let data = output.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    let last = String(decoding: data, as: UTF8.self).split(separator: "\n").last.map(String.init) ?? ""
    let fields = last.split(separator: "\t", maxSplits: 1)
    guard task.terminationStatus == 0, fields.count == 2 else {
        throw Failure(last.isEmpty ? "Update failed. Check the Git clone and retry." : last)
    }
    return ["state": String(fields[0]), "detail": String(fields[1])]
}

final class PhoneLink {
    private var process: Process?
    private var incoming: FileHandle?
    private let writes = DispatchQueue(label: "Portion.phone.replies")
    private(set) var details: [String:String] = [:]
    private var started: ((Any?, String?) -> Void)?

    func start(reply: @escaping (Any?, String?) -> Void,
               handle: @escaping ([String:Any], @escaping (Any?, String?) -> Void) -> Void) throws {
        if !details.isEmpty { reply(details,nil); return }
        guard process == nil else { throw Failure("Sharing is starting.") }
        guard let script = Bundle.main.url(forResource: "phone_server", withExtension: "py") else { throw Failure("Rebuild Portion to restore the phone server.") }
        let task = Process(), requests = Pipe(), responses = Pipe()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        task.arguments = ["-I", "-B", script.path, support.appendingPathComponent("Phone Identity").path]
        task.standardInput = responses
        task.standardOutput = requests
        task.standardError = FileHandle.nullDevice
        let input = responses.fileHandleForWriting
        _ = fcntl(input.fileDescriptor, F_SETNOSIGPIPE, 1)
        try task.run()
        process = task
        incoming = input
        started = reply
        let reader = requests.fileHandleForReading
        DispatchQueue.global(qos: .utility).async {
            var buffer = Data()
            while true {
                let chunk = reader.availableData
                if chunk.isEmpty { break }
                buffer.append(chunk)
                while let newline = buffer.firstIndex(of: 10) {
                    let line = buffer[..<newline]
                    let packet = (try? JSONSerialization.jsonObject(with: line)) as? [String:Any]
                    buffer.removeSubrange(...newline)
                    guard let packet = packet else { continue }
                    DispatchQueue.main.async {
                        guard self.process === task else { return }
                        if let url = packet["url"] as? String, let code = packet["code"] as? String, let fingerprint = packet["fingerprint"] as? String {
                            self.details = ["url":url,"code":code,"fingerprint":fingerprint]
                            let pin = fingerprint.replacingOccurrences(of:":",with:"")
                            let link = "portionjournal://pair?address=" + url + "&pin=" + pin + "&code=" + code
                            for (key, text) in [("qr",url),("iphoneQR",link)] {
                                let filter = CIFilter(name:"CIQRCodeGenerator")
                                filter?.setValue(Data(text.utf8), forKey:"inputMessage")
                                if let img = filter?.outputImage?.transformed(by:CGAffineTransform(scaleX:6,y:6)),
                                   let cg = CIContext(options:[.useSoftwareRenderer:true]).createCGImage(img,from:img.extent),
                                   let png = NSBitmapImageRep(cgImage:cg).representation(using:.png,properties:[:]) {
                                    self.details[key] = "data:image/png;base64," + png.base64EncodedString()
                                }
                            }
                            self.started?(self.details,nil)
                            self.started = nil
                        } else if let error = packet["error"] as? String {
                            self.started?(nil,error)
                            self.started = nil
                        } else if let id = packet["id"] as? String, let message = packet["request"] as? [String:Any] {
                            guard let op = message["op"] as? String, ["load","save","catalog","ai","revision","phoneMeals"].contains(op) else { return }
                            handle(message) { value,error in
                                guard self.process === task else { return }
                                var answer: [String:Any] = ["id":id]
                                if let error = error { answer["error"] = error } else { answer["value"] = value ?? NSNull() }
                                self.writes.async {
                                    if var data = try? JSONSerialization.data(withJSONObject:answer) {
                                        data.append(10)
                                        try? input.write(contentsOf:data)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            DispatchQueue.main.async {
                guard self.process === task else { return }
                self.stop()
            }
        }
    }

    func stop() {
        if let task = process, task.isRunning { task.terminate() }
        process = nil
        incoming = nil
        details = [:]
        started?(nil,"Phone sharing stopped. Check local network access and try again.")
        started = nil
    }
}

// Both devices submit an expected revision. All journal writes run on the main queue.
func writeJournal(_ message: [String:Any], accepting phoneIDs: [String] = []) throws -> [String:Any] {
    guard var value = message["state"] as? [String:Any], let products = value["products"] as? [[String:Any]],
          let meals = value["meals"] as? [[String:Any]], value["version"] as? Int == 1 else { throw Failure("Invalid journal.") }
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
    var receipts: [String] = []
    if fm.fileExists(atPath:journal.path) {
        guard let current = try JSONSerialization.jsonObject(with:Data(contentsOf:journal)) as? [String:Any] else { throw Failure("Could not read the journal.") }
        receipts = current["phoneReceipts"] as? [String] ?? []
        if current["revision"] as? String != message["baseRevision"] as? String {
            return ["conflict":current]
        }
    }
    value["phoneReceipts"] = receipts + phoneIDs
    let revision = UUID().uuidString
    value["revision"] = revision
    try save(JSONSerialization.data(withJSONObject:value),to:journal)
    return ["revision":revision]
}

// Acknowledge and insert in the same journal write. A lost reply can be retried
// even if the user has since edited or deleted the original meal on the Mac.
func acceptPhoneMeals(_ message: [String:Any]) throws -> [String:Any] {
    guard let batch = message["meals"] as? [[String:Any]], batch.count <= 20,
          var current = try JSONSerialization.jsonObject(with: Data(contentsOf: journal)) as? [String:Any],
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
        let result = try writeJournal(["state":current, "baseRevision":current["revision"] ?? NSNull()],
                                      accepting:fresh.map { $0.1 })
        guard let revision = result["revision"] else { throw Failure("Journal changed. Retry syncing.") }
        current["revision"] = revision
    }
    return ["accepted":ids, "products":products, "revision":current["revision"] ?? NSNull()]
}

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    var window: NSWindow!
    var view: WKWebView!
    let model = Model()
    let phone = PhoneLink()
    var journalRevision: String?
    var busy = false
    var checkingUpdate = false
    var installingUpdate = false
    var updateInstalled = false
    var quitAfterUpdate = false
    var offeredRevision = ""
    var lockFile: Int32 = -1
    func applicationDidFinishLaunching(_ notice: Notification) {
        do {
            try fm.createDirectory(at: support, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            lockFile = open(support.appendingPathComponent("journal.lock").path, O_CREAT | O_RDWR | O_CLOEXEC, 0o600)
            guard lockFile >= 0 else { throw Failure("Could not open the journal lock file.") }
            if flock(lockFile, LOCK_EX | LOCK_NB) != 0 {
                guard errno == EWOULDBLOCK else { throw Failure("Could not lock the meal journal.") }
                if let other = NSRunningApplication.runningApplications(withBundleIdentifier: "local.portion.meals").first(where: { $0.processIdentifier != ProcessInfo.processInfo.processIdentifier }) {
                    other.activate(options: [])
                }
                NSApp.terminate(nil)
                return
            }
        } catch {
            let alert = NSAlert(error: error); alert.runModal(); NSApp.terminate(nil); return
        }
        let menu = NSMenu(), appItem = NSMenuItem(), editItem = NSMenuItem()
        menu.addItem(appItem); menu.addItem(editItem)
        let appMenu = NSMenu(), edit = NSMenu(title: "Edit")
        appItem.submenu = appMenu; editItem.submenu = edit
        appMenu.addItem(withTitle: "Quit Portion", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        for (name, action, key) in [("Undo","undo:","z"),("Cut","cut:","x"),("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")] {
            edit.addItem(withTitle: name, action: NSSelectorFromString(action), keyEquivalent: key)
        }
        NSApp.mainMenu = menu
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "portion")
        view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0,y: 0,width: 1120,height: 760), styleMask: [.titled,.closable,.miniaturizable,.resizable], backing: .buffered, defer: false)
        window.title = "Portion"
        window.minSize = NSSize(width: 720,height: 520)
        window.contentView = view
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        let page = Bundle.main.url(forResource: "index", withExtension: "html")!
        view.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        if UserDefaults.standard.bool(forKey:"resumePhoneSharing") && ["iphone.sha256", "android.sha256", "browsers"].contains(where:{ fm.fileExists(atPath:support.appendingPathComponent("Phone Identity/\($0)").path) }) {
            handle(["op":"phoneStart"]) { _,_ in }
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url == Bundle.main.url(forResource: "index", withExtension: "html") ? .allow : .cancel)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if installingUpdate { quitAfterUpdate = true; return .terminateLater }
        return .terminateNow
    }
    func update(install: Bool, reply: @escaping (Any?, String?) -> Void) throws {
        if updateInstalled {
            reply(["state":"installed","detail":"Restart Portion to use the update."],nil)
            return
        }
        guard !checkingUpdate, !installingUpdate else { throw Failure("An update check is already running.") }
        guard !install || !offeredRevision.isEmpty else { throw Failure("Check for updates first.") }
        checkingUpdate = !install
        installingUpdate = install
        let revision = offeredRevision
        offeredRevision = ""
        DispatchQueue.global(qos: .utility).async {
            let result = Result { try runUpdate(install ? "install" : "check", revision: revision) }
            DispatchQueue.main.async {
                self.checkingUpdate = false
                self.installingUpdate = false
                switch result {
                case .success(let status):
                    if status["state"] == "available" { self.offeredRevision = status["detail"] ?? "" }
                    self.updateInstalled = status["state"] == "installed"
                    reply(status,nil)
                case .failure(let error): reply(nil,error.localizedDescription)
                }
                if self.quitAfterUpdate { NSApp.reply(toApplicationShouldTerminate: true) }
            }
        }
    }
    func applicationWillTerminate(_ notice: Notification) { phone.stop(); if let p = model.running, p.isRunning { p.terminate() } }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let msg = message.body as? [String:Any] else { replyHandler(nil,"Unknown message"); return }
        handle(msg, replyHandler:replyHandler)
    }
    func handle(_ msg: [String:Any], replyHandler: @escaping (Any?, String?) -> Void) {
        do {
            switch msg["op"] as? String {
            case "phoneStatus": replyHandler(phone.details,nil)
            case "phoneStart":
                try phone.start(reply:{ value,error in
                    if error == nil { UserDefaults.standard.set(true,forKey:"resumePhoneSharing") }
                    replyHandler(value,error)
                }) { [weak self] message,reply in self?.handle(message,replyHandler:reply) }
            case "phoneStop":
                UserDefaults.standard.set(false,forKey:"resumePhoneSharing")
                phone.stop(); replyHandler(true,nil)
            case "forgetPhone":
                for name in ["iphone.sha256", "android.sha256", "browsers"] {
                    let device = support.appendingPathComponent("Phone Identity/\(name)")
                    if fm.fileExists(atPath:device.path) { try fm.removeItem(at:device) }
                }
                replyHandler(true,nil)
            case "phoneMeals":
                let result = try acceptPhoneMeals(msg)
                journalRevision = result["revision"] as? String
                replyHandler(result,nil)
            case "revision": replyHandler(journalRevision,nil)
            case "load":
                if !fm.fileExists(atPath: journal.path) { replyHandler(NSNull(), nil); return }
                let loaded = try JSONSerialization.jsonObject(with: Data(contentsOf: journal))
                journalRevision = (loaded as? [String:Any])?["revision"] as? String
                replyHandler(loaded,nil)
            case "save":
                let result = try writeJournal(msg)
                if let revision = result["revision"] as? String { journalRevision = revision }
                replyHandler(result,nil)
            case "checkUpdate", "installUpdate":
                try update(install: msg["op"] as? String == "installUpdate", reply: replyHandler)
            case "restartUpdate":
                guard updateInstalled else { throw Failure("Install the update before restarting.") }
                let relaunch = Process()
                relaunch.executableURL = URL(fileURLWithPath: "/bin/sh")
                relaunch.arguments = ["-c", #"while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; exec /usr/bin/open "$2""#, "portion-relaunch", String(ProcessInfo.processInfo.processIdentifier), Bundle.main.bundleURL.path]
                relaunch.standardInput = FileHandle.nullDevice
                relaunch.standardOutput = FileHandle.nullDevice
                relaunch.standardError = FileHandle.nullDevice
                try relaunch.run()
                replyHandler(true,nil)
                NSApp.terminate(nil)
            case "catalog", "downloadCatalog":
                let cache = support.appendingPathComponent("reference.json")
                if msg["op"] as? String == "catalog" {
                    if !fm.fileExists(atPath: cache.path) { replyHandler(NSNull(),nil); return }
                    replyHandler(try JSONSerialization.jsonObject(with: Data(contentsOf: cache)),nil)
                } else {
                    let url = URL(string: "https://www.matvaretabellen.no/api/en/foods.json")!
                    URLSession(configuration: .ephemeral).dataTask(with: url) { data,response,error in
                        do {
                            if let error = error { throw error }
                            guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                                  let data = data, let json = try JSONSerialization.jsonObject(with: data) as? [String:Any],
                                  let foods = json["foods"] as? [[String:Any]], !foods.isEmpty else { throw Failure("Food table download was incomplete.") }
                            try save(data,to:cache)
                            DispatchQueue.main.async { replyHandler(json,nil) }
                        } catch { DispatchQueue.main.async { replyHandler(nil,error.localizedDescription) } }
                    }.resume()
                }
            case "ai":
                guard !busy, let system = msg["system"] as? String, let question = msg["question"] as? String else { throw Failure("A local answer is already in progress.") }
                busy = true
                DispatchQueue.global(qos: .userInitiated).async {
                    let result = Result { try self.model.answer(system: system, question: question) }
                    DispatchQueue.main.async {
                        self.busy = false
                        switch result {
                        case .success(let answer): replyHandler(answer,nil)
                        case .failure(let error): replyHandler(nil,error.localizedDescription)
                        }
                    }
                }
            default: throw Failure("Unknown operation")
            }
        } catch { replyHandler(nil,error.localizedDescription) }
    }
}

if CommandLine.arguments.contains("--check-model") {
    DispatchQueue.global().async {
        do { print(try Model().answer(system:"Answer briefly.",question:"What is two plus two?")); exit(0) }
        catch { print(error); exit(1) }
    }
    dispatchMain()
}
let app = NSApplication.shared
let delegate = App()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
