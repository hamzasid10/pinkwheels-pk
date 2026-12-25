import SwiftUI

struct AccountScreen: View {
    @EnvironmentObject var model: AppModel
    @State private var name = ""
    @State private var phone = ""
    @State private var city = ""
    @State private var capabilities: DTO.PushCapabilities?
    @State private var confirmLogout = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Panel {
                    HStack {
                        Image(systemName: "person.crop.circle.fill").font(.system(size: 45)).foregroundStyle(PinkTheme.accent)
                        VStack(alignment: .leading) {
                            Text(model.me?.profile.fullName ?? "Test account").font(.title2.bold())
                            Text(model.me?.roles.joined(separator: ", ").capitalized ?? "").foregroundStyle(.secondary)
                        }
                    }
                    TextField("Display name", text: $name).textFieldStyle(.roundedBorder)
                    TextField("Fixture phone", text: $phone).keyboardType(.phonePad).textFieldStyle(.roundedBorder)
                    TextField("City", text: $city).textFieldStyle(.roundedBorder)
                    Button("Save profile") {
                        Task {
                            if await model.action({ try await model.api.editOwnProfile(.init(fullName: name, phone: phone, city: city)) }) != nil { await model.refreshProfile() }
                        }
                    }.buttonStyle(PinkPrimary()).disabled(model.busy || name.count < 2 || city.count < 2 || phone.count < 8)
                }
                Panel {
                    NavigationLink("Driver application") { DriverApplicationScreen() }
                    Divider()
                    Text("Notifications").font(.headline)
                    if let capabilities {
                        Label(capabilities.inAppFeed ? "In-app activity available" : "Activity unavailable", systemImage: "bell")
                        Text("Remote push: unavailable • APNs configuration pending").font(.caption).foregroundStyle(.secondary)
                    }
                    Button("Check notification capabilities") { Task {
                        if let result = await model.action({ try await model.api.notificationCapabilities() }) { capabilities = result }
                    } }
                }
                Panel {
                    Text("Development build").font(.headline)
                    Text("Local fixture only. No real rides, GPS, payment, Apple or Google sign-in, or push delivery.").font(.subheadline).foregroundStyle(.secondary)
                    Button("Sign out", role: .destructive) { confirmLogout = true }.disabled(model.busy)
                }
            }.padding(16)
        }.background(PinkTheme.background)
        .task {
            if let p = model.me?.profile { name = p.fullName; phone = p.phone ?? ""; city = p.city ?? "" }
            if let result = await model.action({ try await model.api.notificationCapabilities() }) { capabilities = result }
        }
        .confirmationDialog("Sign out of this local account?", isPresented: $confirmLogout) {
            Button("Sign out", role: .destructive) { Task { await model.signOut() } }
        }
    }
}

struct ActivityScreen: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var rides: [DTO.Ride] = []
    @State private var feed: DTO.NotificationFeed?
    @State private var mode = "Trips"
    @State private var historyDriver = true
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Picker("Activity", selection: $mode) {
                    Text("Trips").tag("Trips"); Text("Updates").tag("Updates")
                }.pickerStyle(.segmented)
                if mode == "Trips" {
                    if model.isDriver {
                        Picker("History type", selection: $historyDriver) { Text("Driving").tag(true); Text("Passenger").tag(false) }.pickerStyle(.segmented)
                    }
                    if rides.isEmpty { EmptyPanel(title: "No trips yet", detail: "Your completed and active fixture rides appear here.") }
                    ForEach(rides, id: \.id) { ride in
                        Panel {
                            HStack { Text(ride.bookingCode).font(.headline); Spacer(); StatusPill(status: ride.status) }
                            Text(ride.pickup.address + " → " + ride.dropoff.address)
                            HStack { Text(pkr(ride.fare)).font(.headline); Spacer(); Text(ride.rideDate).font(.caption) }
                            if ride.side == "rider", ride.status == "completed" {
                                NavigationLink("View or rate trip") { RideHistoryDetail(ride: ride) }
                            }
                        }
                    }
                } else {
                    Text("Server snapshot • not push notifications").font(.caption).foregroundStyle(.secondary)
                    if let feed {
                        if feed.items.isEmpty { EmptyPanel(title: "No updates", detail: "Trip and pool status updates appear here.") }
                        ForEach(feed.items, id: \.id) { item in
                            Panel {
                                HStack { Text(item.kind.replacingOccurrences(of: "_", with: " ").capitalized).font(.headline); Spacer(); StatusPill(status: item.state) }
                                Text(item.updatedAt).font(.caption).foregroundStyle(.secondary)
                                if item.kind.hasPrefix("pool_route") {
                                    NavigationLink("Open route") { PoolDetailScreen(id: item.resourceId, pickup: FixtureConfiguration.pickup, dropoff: FixtureConfiguration.dropoff) }
                                }
                            }
                        }
                        Text("Snapshot " + feed.serverTime).font(.caption).foregroundStyle(.secondary)
                    }
                }
                Button("Refresh activity") { Task { await load() } }.disabled(model.busy)
            }.padding(16)
        }.background(PinkTheme.background).refreshable { await load() }
        .onChange(of: historyDriver) { _, _ in rides = []; Task { await load() } }
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            await load()
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(15)) } catch { break }
                if mode == "Updates", model.message == nil, await model.waitForQuota() {
                    if let result = await model.action({ try await model.api.notificationsFeed() }) { feed = result }
                }
            }
        }
    }
    private func load() async {
        if let result = await model.action({
            if model.isDriver && historyDriver { return try await model.api.driverRideHistory() }
            return try await model.api.riderRideHistory()
        }) { rides = result.rides }
        if let result = await model.action({ try await model.api.notificationsFeed() }) { feed = result }
    }
}
struct RideHistoryDetail: View {
    let ride: DTO.Ride
    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                TripMap(pickup: ride.pickup.coordinates, dropoff: ride.dropoff.coordinates, polyline: ride.polyline)
                Panel { Text(ride.bookingCode).font(.title2.bold()); StatusPill(status: ride.status); Text(pkr(ride.fare)) }
                if ride.side == "rider" && ride.status == "completed" { RatingEditor(id: ride.id, pool: false) }
            }.padding(16)
        }.navigationTitle("Trip")
    }
}

struct SafetyScreen: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var confirm = false
    @State private var includeRide = false
    @State private var includeLocation = false
    @State private var note = ""
    @State private var pending: DTO.SOSRequest?
    @State private var saved: DTO.SOSResult?
    @State private var status: DTO.SOSStatus?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Image(systemName: "shield.lefthalf.filled").font(.system(size: 52)).foregroundStyle(.red)
                Text("Safety simulation").font(.largeTitle.bold())
                Text("This is NOT an emergency service. No real alert, emergency call, or WhatsApp message will be sent. If you are in real danger, contact local emergency services independently.")
                    .font(.headline)
                if let saved {
                    Panel {
                        Label("Fixture alert saved", systemImage: "checkmark.circle.fill")
                        Text("Simulated provider result: " + saved.whatsapp.replacingOccurrences(of: "_", with: " "))
                        Text("Saved is not evidence of emergency assistance or delivery.").font(.caption)
                        if let status { Text(status.resolved ? "Marked resolved in fixture" : "Unresolved in fixture") }
                        Button("Check saved alert") { Task {
                            if let value = await model.action({ try await model.api.sosStatus(id: saved.id) }) { status = value }
                        } }
                    }
                } else {
                    Panel {
                        Toggle("Include my current fixture ride", isOn: $includeRide)
                        Toggle("Include sample location", isOn: $includeLocation)
                        TextField("Optional synthetic note", text: $note, axis: .vertical)
                            .textFieldStyle(.roundedBorder)
                    }.disabled(pending != nil)
                    Button(pending == nil ? "Simulate SOS" : "Retry same simulated alert", role: .destructive) { confirm = true }
                        .buttonStyle(.borderedProminent).tint(.red)
                        .disabled(model.busy || note.count > 500)
                    if pending != nil { Text("Retry reuses the same alert ID.").font(.caption).foregroundStyle(.secondary) }
                }
            }.padding(24)
        }.navigationTitle("SOS").navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        .confirmationDialog("Send a simulated alert to the local fixture only?", isPresented: $confirm) {
            Button("Simulate alert", role: .destructive) { Task { await send() } }
        }
    }
    private func send() async {
        if pending == nil {
            var rideID: String?
            if includeRide {
                guard let result = await model.action({
                    if model.isDriver { return try await model.api.activeDriverRide() }
                    return try await model.api.activeRiderRide()
                }) else { return }
                rideID = result.ride?.id
            }
            pending = DTO.SOSRequest(alertId: newID(), rideId: rideID,
                location: includeLocation ? FixtureConfiguration.pickup : nil,
                note: note.isEmpty ? nil : note)
        }
        guard let body = pending else { return }
        if let result = await model.action({ try await model.api.sendSOS(body) }) { saved = result; pending = nil; note = "" }
    }
}
