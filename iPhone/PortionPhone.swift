import SwiftUI
import AppIntents

struct SyncPortion: AppIntent {
    static var title: LocalizedStringResource = "Sync Portion"
    static var description = IntentDescription("Send queued meals to your paired computer over Wi-Fi.")
    static var openAppWhenRun = false

    @MainActor func perform() async throws -> some IntentResult {
        try await MealQueue.shared.sync()
        return .result()
    }
}

@main
struct PortionPhoneApp: App {
    var body: some Scene {
        WindowGroup { MealLog() }
        #if os(iOS)
        .backgroundTask(.appRefresh(MealQueue.refreshID)) {
            await MealQueue.shared.scheduleRetry()
            try? await MealQueue.shared.sync()
        }
        #endif
    }
}

struct MealLog: View {
    @ObservedObject private var queue = MealQueue.shared
    @Environment(\.scenePhase) private var phase
    @State private var invitation: Invitation?
    @State private var name = ""
    @State private var date = Date()
    @State private var selected = ""
    @State private var grams = ""
    @State private var ingredients: [PhoneIngredient] = []

    private var weight: Double? {
        guard let value = try? Double(grams,format:.number), (0.01...100000).contains(value) else { return nil }
        return value
    }
    private var food: CachedFood? { queue.state.products.first { $0.id == selected } }

    private func sync() async {
        do { try await queue.sync() }
        catch { queue.status = error.localizedDescription }
    }

    var body: some View {
        NavigationStack {
            Form {
                if queue.state.mac == nil {
                    Section("Pair with your computer") {
                        Text("Open Phone sharing in Portion on your computer. Start sharing, expand “Pair the offline phone app”, then scan its QR code with the iPhone Camera.")
                    }
                } else {
                    Section("Meal") {
                        TextField("Meal name",text:$name)
                        DatePicker("Date",selection:$date,displayedComponents:.date)
                        Picker("Product",selection:$selected) {
                            Text("Choose a product").tag("")
                            ForEach(queue.state.products) { Text($0.name).tag($0.id) }
                        }
                        TextField("Weight in grams",text:$grams)
                            #if os(iOS)
                            .keyboardType(.decimalPad)
                            #endif
                        Button("Add ingredient") {
                            guard let food, let weight else { return }
                            let existing = ingredients.first { $0.id == food.id }
                            let total = (existing?.grams ?? 0) + weight
                            guard total <= 100000 else { queue.status = "Ingredient weight exceeds 100,000 g."; return }
                            ingredients.removeAll { $0.id == food.id }
                            ingredients.append(PhoneIngredient(food:food,grams:total))
                            grams = ""
                        }.disabled(weight == nil || food == nil)
                        ForEach(ingredients) { item in
                            HStack {
                                Text(item.food.name)
                                Spacer()
                                Text(item.grams.formatted()+" g")
                                Button(role:.destructive) { ingredients.removeAll { $0.id == item.id } } label: {
                                    Image(systemName:"minus.circle").accessibilityLabel("Remove "+item.food.name)
                                }.buttonStyle(.borderless)
                            }
                        }
                        Button("Save meal") {
                            do {
                                try queue.enqueue(name:name,date:date,items:ingredients)
                                name = ""; grams = ""; ingredients = []; date = Date()
                                queue.status = "Meal saved on this iPhone."
                                if !queue.busy { Task { await sync() } }
                            } catch { queue.status = error.localizedDescription }
                        }.disabled(ingredients.isEmpty || name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
                    }
                    Section("Waiting to sync (\(queue.state.meals.count))") {
                        ForEach(queue.state.meals) { meal in
                            HStack { Text(meal.name); Spacer(); Text(meal.date).foregroundStyle(.secondary) }
                        }
                        Button(queue.busy ? "Syncing…" : "Sync now") { Task { await sync() } }.disabled(queue.busy)
                    }
                }
                if !queue.status.isEmpty { Text(queue.status).foregroundStyle(.secondary) }
            }
            .navigationTitle("Portion")
            .onOpenURL { url in
                do { invitation = try Invitation(url) } catch { queue.status = error.localizedDescription }
            }
            .alert(item:$invitation) { invite in
                Alert(title:Text("Pair with this computer?"), message:Text(invite.address.absoluteString),
                      primaryButton:.default(Text("Pair")) {
                        Task {
                            do {
                                let previous = queue.state.mac?.journalID
                                try await queue.pair(invite)
                                if previous != queue.state.mac?.journalID { ingredients = []; selected = "" }
                                await sync()
                            } catch { queue.status = error.localizedDescription }
                        }
                      },secondaryButton:.cancel())
            }
            .task { if queue.state.mac != nil && !queue.busy { await sync() } }
            .onChange(of:phase) { newPhase in
                if newPhase == .active && !queue.busy && !queue.state.meals.isEmpty {
                    Task { await sync() }
                } else if newPhase == .background { queue.scheduleRetry() }
            }
        }
    }
}
