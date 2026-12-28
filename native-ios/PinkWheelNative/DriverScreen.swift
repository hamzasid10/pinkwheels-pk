import SwiftUI
import MapKit

private typealias DriverRequest = DTO.DriverOffersOffersItem

private struct DriverButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.weight(.semibold))
            .foregroundStyle(.white).padding(.horizontal, 10)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(Color(red: 0.73, green: 0.31, blue: 0.47), in: RoundedRectangle(cornerRadius: 15))
            .opacity(enabled ? (configuration.isPressed ? 0.78 : 1) : 0.42)
    }
}

private struct JourneyStops: View {
    let pickup: String
    let dropoff: String
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label(pickup, systemImage: "circle.fill")
            Label(dropoff, systemImage: "flag.fill")
        }.font(.subheadline).labelStyle(RouteLabel())
    }
    private struct RouteLabel: LabelStyle {
        func makeBody(configuration: Configuration) -> some View {
            HStack(alignment: .firstTextBaseline) {
                configuration.icon.font(.caption).foregroundStyle(PinkTheme.accent).frame(width: 18)
                configuration.title
            }
        }
    }
}

struct DriverScreen: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var overview: DTO.DriverOverview?
    @State private var ride: DTO.Ride?
    @State private var completed: DTO.Ride?
    @State private var offers: [DriverRequest] = []
    @State private var selected: String?
    @State private var editing = false
    @State private var quote = ""
    @State private var pin = ""
    @State private var showMap = false
    @State private var showPassenger = false
    @State private var failed = false
    @State private var refreshing = false
    @State private var notice: String?
    @State private var locationSent = false
    @State private var showSafety = false
    @State private var history = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if failed {
                    EmptyPanel(title: "Couldn’t update your rides", detail: "Check your connection and pull down to retry.")
                    Button("Try again") { Task { await refresh() } }.buttonStyle(DriverButton())
                } else if let overview {
                    if let app = overview.application, app.status == "approved" {
                        if app.mode != "driver" {
                            Panel {
                                Label("You’re approved!", systemImage: "checkmark.seal.fill").font(.title2)
                                Text("Start offline and go online when you’re ready.").foregroundStyle(.secondary)
                                Button("Go to Driver Mode") {
                                    Task { await changeMode("driver") }
                                }.buttonStyle(DriverButton())
                                Button("Continue as passenger") { showPassenger = true }
                            }
                        } else if let ride, !ride.terminal {
                            activeTrip(ride)
                        } else if let completed {
                            receipt(completed)
                        } else {
                            drive(app, overview.locationSharing)
                        }
                    } else {
                        NavigationLink("View driver application") { DriverApplicationScreen() }
                    }
                } else { ProgressView("Loading driver status…") }
            }.padding(16).disabled(model.busy || refreshing)
        }
        .background(PinkTheme.background)
        .navigationTitle(selected == nil ? "Pink Wheel" : (editing ? "Your fare" : "Ride request"))
        .navigationDestination(isPresented: $history) { DriverTrips() }
        .sheet(isPresented: $showSafety) { NavigationStack { SafetyScreen() } }
        .sheet(isPresented: $showPassenger) {
            NavigationStack { RiderScreen().navigationTitle("Passenger mode").toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { showPassenger = false } }
            } }
        }
        .refreshable { await refresh() }
        .task(id: scenePhase) {
            guard scenePhase == .active else { pin = ""; return }
            while !Task.isCancelled {
                if !showPassenger, !showSafety, !history, model.message == nil, completed == nil, await model.waitForQuota() {
                    await refresh()
                }
                do { try await Task.sleep(for: .seconds(10)) } catch { return }
            }
        }
        .onDisappear { pin = ""; offers = []; selected = nil; editing = false }
    }

    @ViewBuilder private func drive(_ app: DTO.DriverApplication, _ consent: Bool) -> some View {
        let online = app.online && consent
        if online, let item = offers.first(where: { $0.id == selected }) {
            Button("All requests", systemImage: "chevron.left") { resetSelection() }
            request(item, expanded: true)
        } else {
            if let notice {
                Label(notice, systemImage: "bell.fill").font(.subheadline).foregroundStyle(PinkTheme.accent)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            if !online || offers.isEmpty || showMap {
                Map(initialPosition: .region(.init(center: FixtureConfiguration.pickup.coordinate,
                      span: .init(latitudeDelta: 0.055, longitudeDelta: 0.055))), interactionModes: [.pan, .zoom]) {
                    Annotation("Simulated position", coordinate: FixtureConfiguration.pickup.coordinate) {
                        Circle().fill(PinkTheme.accent).frame(width: 14, height: 14)
                            .overlay(Circle().stroke(.white, lineWidth: 3)).padding(13)
                            .background(PinkTheme.soft, in: Circle())
                    }
                }.frame(height: 320).clipShape(RoundedRectangle(cornerRadius: 22))
            }
            Panel {
                HStack {
                    Circle().fill(online ? Color.green : Color.secondary).frame(width: 9, height: 9)
                    Text(online ? (offers.isEmpty ? "Waiting for requests" : "Online") : "You’re offline").font(.headline)
                    Spacer()
                    if app.online { Button("Go offline") { Task { await availability(false) } } }
                }
                if !online {
                    Text("Share your simulated location to receive nearby requests.").font(.subheadline).foregroundStyle(.secondary)
                    Toggle("Share simulated location", isOn: Binding(get: { consent }, set: { value in
                        Task {
                            if await model.action({ try await model.api.locationConsent(.init(enabled: value)) }) != nil { await refresh() }
                        }
                    }))
                    Button("Go online") { Task { await availability(true) } }.buttonStyle(DriverButton()).disabled(!consent || app.online)
                } else {
                    if offers.isEmpty { Text("New offers will appear here automatically.").font(.subheadline).foregroundStyle(.secondary) }
                    if !locationSent {
                        Button("Update simulated location", systemImage: "location") { Task { await sendLocation() } }
                    }
                    if locationSent { Text("Simulated location updated").font(.caption).foregroundStyle(.secondary) }
                    Button("Check for requests", systemImage: "arrow.clockwise") {
                        Task {
                            if await model.action({ try await model.api.driverDispatch() }) != nil { await refresh() }
                        }
                    }.font(.subheadline)
                }
            }
            if online && !offers.isEmpty {
                HStack {
                    Text("Ride requests (\(offers.count))").font(.title3.weight(.semibold))
                    Spacer()
                    Button(showMap ? "Hide map" : "Map", systemImage: "map") { showMap.toggle() }
                }
                ForEach(offers, id: \.id) { request($0, expanded: false) }
            }
            if !app.online {
                Button("Switch to passenger mode") { Task { await changeMode("passenger") } }
            }
        }
    }

    @ViewBuilder private func request(_ item: DriverRequest, expanded: Bool) -> some View {
        let counter = item.negotiationState == "rider_countered" ? wholeFare(item.counterFare) : nil
        let amount = counter ?? item.fare
        let waiting = item.negotiationState == "driver_quoted" && counter == nil
        Panel {
            HStack {
                Text(pkr(amount)).font(.title2.weight(.semibold))
                Spacer()
                StatusPill(status: counter != nil ? "Counteroffer" : (waiting ? "Quote sent" : item.vehicle))
            }
            JourneyStops(pickup: item.pickup, dropoff: item.dropoff)
            Text(summary(item)).font(.caption).foregroundStyle(.secondary)
            if let value = item.quoteFare { Text("Your quote · " + pkr(value)).font(.subheadline) }
            if !expanded {
                Button("View request", systemImage: "chevron.right") { choose(item, edit: false) }
            } else {
                Text("Expires " + String(item.expiresAt.dropFirst(11).prefix(5)) + " UTC · fixture clock").font(.caption).foregroundStyle(.secondary)
            }
            if item.negotiated, let limits = item.limits, limits.minimumFare <= limits.maximumFare {
                let range = limits.minimumFare...limits.maximumFare
                if expanded && editing {
                    TextField("Your fare in PKR", text: $quote).keyboardType(.numberPad)
                        .textFieldStyle(.roundedBorder).font(.title2)
                    Text("Allowed: \(pkr(range.lowerBound)) – \(pkr(range.upperBound))").font(.footnote)
                    Button("Send quote") {
                        if let value = Int(quote), range.contains(value) { Task { await negotiate(item, "driver_quote", value) } }
                    }.buttonStyle(DriverButton()).disabled(!range.contains(Int(quote) ?? -1))
                    Button("Back to request") { editing = false }
                } else {
                    if waiting {
                        Text("Waiting for the rider to confirm").font(.subheadline).foregroundStyle(.secondary)
                    } else {
                        Button((counter == nil ? "Offer " : "Accept ") + pkr(amount)) {
                            Task { await negotiate(item, counter == nil ? "driver_quote" : "driver_accept_counter", amount) }
                        }.buttonStyle(DriverButton()).disabled(!range.contains(amount))
                    }
                    Button(waiting || counter != nil ? "Make another offer" : "Make offer") { choose(item, edit: true) }
                        .frame(minHeight: 44)
                    if expanded {
                        Button("Decline request", role: .destructive) { Task { await negotiate(item, "decline", nil) } }
                    }
                }
            } else if !item.negotiated {
                Text("Fixed fare · acceptance unavailable in this simulator").font(.footnote)
                Button("Decline request", role: .destructive) {
                    Task {
                        if await model.action({ try await model.api.respondLegacyOffer(id: item.id, .init(rideId: item.rideId, accept: false)) }) != nil { await refresh() }
                    }
                }
            } else { Text("Fare limits unavailable. Refresh to retry.") }
        }
    }
    private func summary(_ item: DriverRequest) -> String {
        var parts = [item.vehicle.capitalized, item.pickupDistanceKm.formatted(.number.precision(.fractionLength(0...1))) + " km away"]
        if let km = item.distanceKm { parts.append(km.formatted() + " km trip") }
        if let min = item.durationMin { parts.append(min.formatted() + " min") }
        return parts.joined(separator: " · ")
    }
    private func choose(_ item: DriverRequest, edit: Bool) {
        selected = item.id; editing = edit; quote = String(wholeFare(item.quoteFare) ?? item.fare); notice = nil
    }
    private func resetSelection() { selected = nil; editing = false; quote = "" }

    @ViewBuilder private func activeTrip(_ ride: DTO.Ride) -> some View {
        TripMap(pickup: ride.pickup.coordinates, dropoff: ride.dropoff.coordinates, polyline: ride.polyline)
        Panel {
            HStack { Text(ride.bookingCode).font(.headline); Spacer(); StatusPill(status: ride.status) }
            JourneyStops(pickup: ride.pickup.address, dropoff: ride.dropoff.address)
            LabeledContent("Agreed cash fare", value: pkr(ride.fare)).font(.headline)
            if let rider = ride.rider { Label(rider.name, systemImage: "person.crop.circle") }
            if ["driver_assigned", "accepted"].contains(ride.status) {
                Button("Heading to pickup") { Task { await tripAction(ride, "arriving") } }.buttonStyle(DriverButton())
            } else if ride.status == "driver_arriving" {
                Button("Arrived at pickup") { Task { await tripAction(ride, "arrived") } }.buttonStyle(DriverButton())
            } else if ride.status == "arrived" {
                Text("Ask the rider for their four-digit trip PIN.").font(.subheadline)
                SecureField("Rider's 4-digit PIN", text: $pin).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                Button("Verify PIN and start") {
                    Task {
                        let entered = pin; pin = ""
                        if let v = await model.action({ try await model.api.startRide(id: ride.id, .init(pin: entered)) }) { self.ride = v }
                    }
                }.buttonStyle(DriverButton()).disabled(!pinValid(pin))
            } else if ["ride_started", "in_progress"].contains(ride.status) {
                Button("Complete ride") { Task { await tripAction(ride, "complete") } }.buttonStyle(DriverButton())
            }
            Button("Safety & SOS", systemImage: "shield") { showSafety = true }
        }.disabled(model.busy)
    }

    private func receipt(_ trip: DTO.Ride) -> some View {
        Panel {
            Label("Ride completed", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
            Text("Cash to collect").foregroundStyle(.secondary)
            Text(pkr(trip.fare)).font(.largeTitle.weight(.semibold))
            JourneyStops(pickup: trip.pickup.address, dropoff: trip.dropoff.address)
            Text("Agreed fare only. This is not a payout record.").font(.caption)
            Button("Back to drive") { completed = nil; Task { await refresh() } }.buttonStyle(DriverButton())
            Button("View trip history") { history = true }
        }
    }
    private func changeMode(_ mode: String) async {
        guard let result = await model.action({ try await model.api.driverMode(.init(mode: mode)) }) else { return }
        if result.mode == "driver" && result.online { await availability(false) }
        else { await refresh() }
    }
    private func availability(_ online: Bool) async {
        guard let app = await model.action({ try await model.api.driverAvailability(.init(online: online)) }) else { return }
        await refresh()
        if app.online && !failed { await sendLocation() }
    }
    private func sendLocation() async {
        guard overview?.locationSharing == true, overview?.application?.online == true else { return }
        locationSent = await model.action({ try await model.api.uploadDriverLocation(.init(
            lat: FixtureConfiguration.pickup.lat, lng: FixtureConfiguration.pickup.lng, heading: 90)) }) != nil
        if locationSent { await refresh() }
    }
    private func negotiate(_ offer: DriverRequest, _ action: String, _ fare: Int?) async {
        guard ride == nil, offers.contains(offer), !model.busy else { return }
        if await model.action({ try await model.api.negotiateOffer(id: offer.id, .init(rideId: offer.rideId, action: action, fare: fare)) }) != nil {
            resetSelection()
            await refresh()
        } else { offers = []; resetSelection(); failed = true }
    }
    private func tripAction(_ ride: DTO.Ride, _ action: String) async {
        if let result = await model.action({ try await model.api.driverRideStatus(id: ride.id, .init(action: action)) }) {
            self.ride = result.terminal ? nil : result; pin = ""
            if result.status == "completed" { completed = result }
            if result.terminal { await refresh() }
        }
    }
    private func refresh() async {
        guard !refreshing, !model.busy, !Task.isCancelled else { return }
        refreshing = true
        defer { refreshing = false }
        guard let value = await model.action({ try await model.api.driverOverview() }) else { failed = true; return }
        overview = value
        failed = false
        guard let app = value.application, app.status == "approved", app.mode == "driver" else {
            ride = nil; offers = []; resetSelection(); pin = ""; completed = nil; return
        }
        guard let active = await model.action({ try await model.api.activeDriverRide() }) else { failed = true; return }
        if ride?.id != active.ride?.id { pin = "" }
        ride = active.ride?.terminal == false ? active.ride : nil
        guard ride == nil, app.online, value.locationSharing else {
            if ride != nil { completed = nil }
            offers = []; resetSelection(); notice = nil; locationSent = false; return
        }
        guard let result = await model.action({ try await model.api.driverOffers() }) else { failed = true; return }
        let previous = offers
        offers = result.offers
        if let selected, !offers.contains(where: { $0.id == selected }) {
            resetSelection(); notice = "This request is no longer available."
        } else if offers.contains(where: { item in
            item.negotiationState == "rider_countered" && !previous.contains(item)
        }) {
            notice = "A rider sent a counteroffer"
        } else if offers.contains(where: { item in !previous.contains(where: { $0.id == item.id }) }) {
            notice = "New ride request"; showMap = false
        } else if offers.isEmpty { notice = nil }
    }
}

struct DriverTrips: View {
    @EnvironmentObject var model: AppModel
    @State private var rides: [DTO.Ride]?
    @State private var filter = "All"
    var body: some View {
        List {
            Picker("Trip status", selection: $filter) {
                ForEach(["All", "Completed", "Cancelled"], id: \.self) { Text($0).tag($0) }
            }.pickerStyle(.segmented)
            if let rides {
                let visible = rides.filter { filter == "All" || $0.status == filter.lowercased() }
                if visible.isEmpty { Text("No trips in this view").foregroundStyle(.secondary) }
                ForEach(visible, id: \.id) { trip in
                    NavigationLink { RideHistoryDetail(ride: trip) } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            Text(trip.dropoff.address).font(.headline)
                            Text(trip.rideDate + " · " + trip.status.capitalized).font(.caption).foregroundStyle(.secondary)
                            if trip.status == "completed" { Text(pkr(trip.fare)) }
                        }
                    }
                }
            } else { Button("Load trips") { Task { await load() } } }
        }.navigationTitle("Your trips").task { await load() }.refreshable { await load() }
    }
    private func load() async {
        rides = (await model.action { try await model.api.driverRideHistory() })?.rides
    }
}

struct DriverEarnings: View {
    @EnvironmentObject var model: AppModel
    @State private var earnings: DTO.Earnings?
    @State private var recent: [DTO.Ride] = []
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let earnings {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Total gross fares")
                        Text(pkr(earnings.totalEarnings)).font(.largeTitle.weight(.semibold))
                        Text("\(earnings.completedRides) completed rides · Before fees").font(.footnote)
                    }.frame(maxWidth: .infinity, alignment: .leading).padding(20)
                        .background(PinkTheme.soft, in: RoundedRectangle(cornerRadius: 20))
                    Panel {
                        LabeledContent("Ride fares", value: pkr(earnings.rideEarnings))
                        LabeledContent("Pink Pool fares", value: pkr(earnings.poolEarnings))
                    }
                    Text("Recent completed rides").font(.headline)
                    ForEach(Array(recent.prefix(5)), id: \.id) { trip in
                        Panel { LabeledContent(trip.dropoff.address, value: pkr(trip.fare)); Text(trip.rideDate).font(.caption) }
                    }
                } else { Button("Load earnings") { Task { await load() } } }
            }.padding()
        }.background(PinkTheme.background).task { await load() }.refreshable { await load() }
    }
    private func load() async {
        earnings = await model.action { try await model.api.driverEarnings() }
        if earnings != nil, let data = await model.action({ try await model.api.driverRideHistory() }) {
            recent = data.rides.filter { $0.status == "completed" }.sorted { $0.createdAt > $1.createdAt }
        }
    }
}

struct DriverAccount: View {
    @EnvironmentObject var model: AppModel
    @State private var reviews: DTO.Reviews?
    @State private var logout = false
    @State private var driver: DTO.DriverOverview?
    @State private var passenger = false
    var body: some View {
        List {
            Section {
                Label(model.me?.profile.fullName ?? "Driver", systemImage: "person.crop.circle.fill").font(.title2)
                if let app = driver?.application { StatusPill(status: app.status) }
            }
            Section {
                NavigationLink("Personal details & activity settings") { AccountScreen() }
                NavigationLink("Driving documents") { DriverApplicationScreen() }
                NavigationLink("Pink Pool") { PoolScreen() }
                NavigationLink("Activity & passenger trips") { ActivityScreen() }
                NavigationLink("Safety & location") {
                    List {
                        if let driver {
                            Toggle("Share simulated location", isOn: Binding(get: { driver.locationSharing }, set: { enabled in
                                Task {
                                    if await model.action({ try await model.api.locationConsent(.init(enabled: enabled)) }) != nil { await load() }
                                }
                            })).disabled(model.busy)
                        }
                        NavigationLink("Emergency help · simulator") { SafetyScreen() }
                    }.navigationTitle("Safety & location")
                }
            }
            Section("Ratings & reviews") {
                if let reviews {
                    if let avg = reviews.average { Label(avg.formatted() + " · \(reviews.ratingCount) ratings", systemImage: "star.fill") }
                    else { Text("Not rated yet") }
                    ForEach(reviews.reviews, id: \.id) { review in Text("\(review.stars)/5 · " + (review.comment ?? "")) }
                } else { Button("Load reviews") { Task { reviews = await model.action { try await model.api.driverReviews() } } } }
            }
            Button("Switch to passenger mode") {
                Task {
                    if let result = await model.action({ try await model.api.driverMode(.init(mode: "passenger")) }), result.mode == "passenger" {
                        passenger = true
                    }
                }
            }.disabled(model.busy)
            Button("Sign out", role: .destructive) { logout = true }
        }.task { await load() }
        .sheet(isPresented: $passenger) { NavigationStack { RiderScreen().navigationTitle("Passenger") } }
        .confirmationDialog("Sign out?", isPresented: $logout) {
            Button("Sign out", role: .destructive) { Task { await model.signOut() } }
        }
    }
    private func load() async { driver = await model.action { try await model.api.driverOverview() } }
}

/// Fixture onboarding uses prefilled synthetic identity only; document uploads stay disabled.
struct DriverApplicationScreen: View {
    @EnvironmentObject var model: AppModel
    @State private var overview: DTO.DriverOverview?

    @State private var kind = "car"
    @State private var make = "Example"
    @State private var carModel = "Car"
    @State private var year = "2025"
    @State private var registration = "TEST-123"
    @State private var color = "Pink"
    @State private var vehicleID = newID()
    @Environment(\.dismiss) private var dismiss
    @SceneStorage("fixture.applicant.step") private var page = 0
    @State private var checks = [false, false, false, false]
    @State private var showDetails = false
    @State private var failed = false
    private let steps = ["Become a driver", "Confirm your details", "Contact details", "Identity verification",
                         "Driving licence", "Vehicle details", "Vehicle documents", "Safety & agreements", "Review & submit"]
    private let agreements = ["My sample information is correct.", "I agree to the driver terms.",
                              "I agree to identity and background checks.", "I accept the safety and community guidelines."]
    private var eligible: Bool { model.me?.userId == "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }
    private var validVehicle: Bool {
        (2...40).contains(make.count) && (1...40).contains(carModel.count) && (2...30).contains(color.count)
            && (1990...2031).contains(Int(year) ?? 0)
            && registration.uppercased().range(of: #"^[A-Z]{2,4}[- ]?\d{1,4}([- ]?\d{2,4})?$"#, options: .regularExpression) != nil
    }
    private var documentsReady: Bool {
        let required = ["cnic_front", "cnic_back", "selfie", "licence_front", "registration", "vehicle_front", "vehicle_back"]
        return required.allSatisfy { key in overview?.documents.contains(where: { $0.type == key }) == true }
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let overview {
                    if let app = overview.application, !["incomplete", "info_requested"].contains(app.status) {
                        status(app, overview)
                    } else if eligible {
                        form(overview)
                    } else {
                        intro
                        Text("Sign in with the Applicant test account to try the application.").foregroundStyle(.secondary)
                    }
                } else if failed { Button("Reload application") { Task { await load() } } }
                else { ProgressView("Loading application…") }
            }.padding(18).disabled(model.busy)
        }.background(PinkTheme.background).navigationTitle("Driver application")
            .task { await load() }.refreshable { await load() }
    }
    private var intro: some View {
        VStack(alignment: .leading, spacing: 18) {
            Image(systemName: "car.fill").font(.title).padding(18).background(PinkTheme.soft, in: Circle()).foregroundStyle(PinkTheme.accent)
            Text("Become a driver").font(.title.weight(.semibold))
            Text("Complete your registration. An admin must approve your application before you can drive.")
            Panel {
                Label("Identity card & selfie", systemImage: "person.text.rectangle")
                Divider()
                Label("Driving licence", systemImage: "creditcard")
                Divider()
                Label("Vehicle details", systemImage: "car")
            }
        }
    }
    @ViewBuilder private func status(_ app: DTO.DriverApplication, _ info: DTO.DriverOverview) -> some View {
        let approved = app.status == "approved"
        let pending = ["pending", "pending_review", "submitted", "under_review"].contains(app.status)
        Panel {
            Image(systemName: approved ? "checkmark.circle" : (pending ? "clock" : "exclamationmark.triangle"))
                .font(.largeTitle).foregroundStyle(approved ? Color.green : PinkTheme.accent)
            Text(approved ? "You’re approved!" : (pending ? "Under review" : "Contact support")).font(.title2.weight(.semibold))
            StatusPill(status: app.status)
            if let note = app.adminNote { Text(note) }
            if pending { Text("You can still ride as a passenger while we review your documents.") }
            DisclosureGroup("View application", isExpanded: $showDetails) {
                Text(app.fullName)
                Text(app.cnicMasked ?? "Identity unavailable")
                ForEach(info.vehicles, id: \.id) { Text($0.registration) }
                ForEach(info.documents, id: \.id) { doc in
                    LabeledContent(doc.type.replacingOccurrences(of: "_", with: " "), value: doc.verified ? "Verified" : "In review")
                }
            }
            if approved && model.isDriver {
                Text("Open the Drive tab to manage your availability.").font(.subheadline)
            }
            Button("Back to account") { dismiss() }
        }
    }
    @ViewBuilder private func form(_ info: DTO.DriverOverview) -> some View {
        if page == 0 {
            intro
            Button("Apply as driver") { page = 1 }.buttonStyle(DriverButton())
            Button("Not now") { dismiss() }
        } else {
            let step = [0,1,1,2,3,4,4,5,6][page]
            HStack {
                Text("STEP \(step) OF 6").font(.caption.weight(.semibold))
                Spacer()
                Button(page == 5 ? "Exit without edits" : "Save & exit") { dismiss() }
            }
            ProgressView(value: Double(step), total: 6)
            Text(steps[page]).font(.title2.weight(.semibold))
            Text("Simulator only. Use the sample identity and documents.").font(.footnote).foregroundStyle(.secondary)
            if let note = info.application?.adminNote { Text(note) }
            Panel {
                switch page {
                case 1:
                    LabeledContent("Full legal name", value: "Fixture Applicant")
                    LabeledContent("Guardian", value: "Optional")
                    LabeledContent("Date of birth", value: "01 Jan 1990")
                    LabeledContent("Gender", value: "Female")
                    LabeledContent("Phone", value: "+923000000000")
                    LabeledContent("Email", value: "applicant@example.test")
                case 2:
                    LabeledContent("Home address", value: "Fixture address")
                    LabeledContent("City", value: "Lahore")
                    LabeledContent("Emergency contact", value: "Fixture contact")
                    LabeledContent("Emergency phone", value: "+923000000000")
                case 3:
                    LabeledContent("CNIC", value: info.application?.cnicMasked ?? "•••••-0000")
                    documents(["cnic_front", "cnic_back", "selfie"], info)
                case 4:
                    LabeledContent("Licence", value: "TEST-LICENCE")
                    LabeledContent("Valid until", value: "2035-12-31")
                    LabeledContent("Category", value: "Car")
                    documents(["licence_front", "licence_back"], info)
                case 5:
                    Picker("Vehicle", selection: $kind) {
                        ForEach(["car", "scooty", "bike"], id: \.self) { Text($0.capitalized).tag($0) }
                    }.pickerStyle(.segmented)
                    TextField("Make", text: $make)
                    TextField("Model", text: $carModel)
                    TextField("Model year", text: $year).keyboardType(.numberPad)
                    TextField("Colour", text: $color)
                    TextField("Registration", text: $registration)
                    if !validVehicle { Text("Check the vehicle details. Use a year from 1990–2031 and a sample plate like TEST-123.").font(.footnote) }
                case 6:
                    documents(["registration", "vehicle_front", "vehicle_back", "insurance", "ownership"], info)
                case 7:
                    ForEach(agreements.indices, id: \.self) { i in Toggle(agreements[i], isOn: $checks[i]) }
                default:
                    ForEach([1,3,4,5,7], id: \.self) { index in
                        Button { page = index } label: { HStack { Text(steps[index]); Spacer(); Text("Review") } }
                        Divider()
                    }
                    Text(info.application?.cnicMasked ?? "Identity missing")
                    Text(registration)
                    if !documentsReady { Text("Required sample documents are missing.") }
                }
            }.textFieldStyle(.roundedBorder)
            HStack {
                Button("Back") { page -= 1 }.frame(minWidth: 60, minHeight: 44)
                Button(page == 8 ? "Submit for approval" : "Save & continue") {
                    Task { await advance() }
                }.buttonStyle(DriverButton())
                    .disabled((page == 5 && !validVehicle) || (page >= 7 && checks.contains(false)) ||
                              (page == 8 && (!documentsReady || info.vehicles.isEmpty)))
            }
        }
    }
    private func documents(_ names: [String], _ info: DTO.DriverOverview) -> some View {
        ForEach(names, id: \.self) { key in
            let optional = ["licence_back","insurance","ownership"].contains(key)
            let present = info.documents.contains(where: { $0.type == key })
            LabeledContent(key.replacingOccurrences(of: "_", with: " ").capitalized,
                           value: present ? "On file" : (optional ? "Optional" : "Missing"))
        }
    }
    private func advance() async {
        guard eligible, !model.busy else { return }
        if page == 2 && overview?.application == nil {
            await register()
            guard overview?.application != nil else { return }
        }
        if page == 5 {
            guard validVehicle, let modelYear = Int(year),
                  await model.action({ try await model.api.saveVehicle(.init(vehicleId: vehicleID, kind: kind,
                    make: make, model: carModel, modelYear: modelYear, color: color, registration: registration)) }) != nil else { return }
            await load()
        }
        if page == 8 {
            guard !checks.contains(false), documentsReady, overview?.vehicles.isEmpty == false else { return }
            if await model.action({ try await model.api.submitDriver(.init(correct: true, terms: true, background: true, guidelines: true)) }) != nil {
                page = 0
                await load()
            }
        } else { page += 1 }
    }
    private func load() async {
        if let result = await model.action({ try await model.api.driverOverview() }) {
            overview = result
            if result.application == nil && page > 2 { page = 0 }
            if let v = result.vehicles.first {
                vehicleID = v.id
                registration = v.registration
                kind = v.kind
                make = v.make ?? make
                carModel = v.model ?? carModel
                color = v.color ?? color
                if let y = v.modelYear { year = String(y) }
            }
            if page > 5 && result.vehicles.isEmpty { page = 5 }
            if page == 8 && checks.contains(false) { page = 7 }
        } else { failed = true }
    }
    private func register() async {
        let body = DTO.RegisterDriver(fullName: "Fixture Applicant", guardianName: nil, dateOfBirth: "1990-01-01", gender: "female",
               phone: "+923000000000", email: "applicant@example.test", homeAddress: "Fixture address", city: "Lahore",
               emergencyContactName: "Fixture contact", emergencyContactPhone: "+923000000000", cnic: "0000000000000",
               licenceNo: "TEST-LICENCE", licenceExpiry: "2035-12-31", licenceCategory: "Car")
        if await model.action({ try await model.api.registerDriver(body) }) != nil { await load() }
    }
}
