import Cocoa
import WebKit
import Metal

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

final class App: NSObject, NSApplicationDelegate, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    var window: NSWindow!
    var view: WKWebView!
    let model = Model()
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
    func applicationWillTerminate(_ notice: Notification) { if let p = model.running, p.isRunning { p.terminate() } }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, let msg = message.body as? [String:Any] else { replyHandler(nil,"Unknown message"); return }
        do {
            switch msg["op"] as? String {
            case "load":
                if !fm.fileExists(atPath: journal.path) { replyHandler(NSNull(), nil); return }
                replyHandler(try JSONSerialization.jsonObject(with: Data(contentsOf: journal)),nil)
            case "save":
                guard let value = msg["state"] as? [String:Any], value["meals"] is [Any], value["products"] is [Any] else { throw Failure("Invalid journal") }
                try save(JSONSerialization.data(withJSONObject: value), to: journal)
                replyHandler(true,nil)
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
