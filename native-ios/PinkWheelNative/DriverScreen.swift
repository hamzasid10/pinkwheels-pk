import SwiftUI

struct DriverScreen: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var overview: DTO.DriverOverview?
    @State private var ride: DTO.Ride?
    @State private var offers: [DTO.DriverOffersOffersItem] = []
    @State private var quote = ""
    @State private var pin = ""
    @State private var lastUpload: String?
    @State private var earnings: DTO.Earnings?
    @State private var reviews: DTO.Reviews?
    @State private var showPassenger = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let overview {
                    Panel {
                        HStack { Text("Driver dashboard").font(.title2.bold()); Spacer()
                            StatusPill(status: overview.application?.status ?? "not registered") }
                        if let app = overview.application {
                            Text(app.fullName).font(.headline)
                            Text(app.online ? "Online • accepting requests" : "Offline").foregroundStyle(app.online ? Color.green : Color.secondary)
                            Button(app.mode == "driver" ? "Switch to passenger mode" : "Switch to driver mode") {
                                Task { await mutate { try await model.api.driverMode(.init(mode: app.mode == "driver" ? "passenger" : "driver")) } }
                            }.disabled(model.busy)
                            if app.mode == "passenger" {
                                Button("Book a ride as passenger") { showPassenger = true }.buttonStyle(PinkPrimary())
                            }
                            if app.status == "approved" && app.mode == "driver" {
                                Button(app.online ? "Go offline" : "Go online") {
                                    Task { await mutate { try await model.api.driverAvailability(.init(online: !app.online)) } }
                                }.buttonStyle(PinkPrimary()).disabled(model.busy || (!app.online && !overview.locationSharing))
                            }
                            Toggle("Share simulated location", isOn: Binding(
                                get: { overview.locationSharing },
                                set: { desired in
                                    Task {
                                        if await model.action({ try await model.api.locationConsent(.init(enabled: desired)) }) != nil {
                                            lastUpload = nil; await refresh()
                                        }
                                    }
                                }
                            )).disabled(model.busy)
                            if app.online && app.mode == "driver" && overview.locationSharing {
                                Button("Send fixture location", systemImage: "location.fill") {
                                    Task {
                                        if let result = await model.action({ try await model.api.uploadDriverLocation(.init(
                                            lat: FixtureConfiguration.pickup.lat, lng: FixtureConfiguration.pickup.lng, heading: 90)) }) { lastUpload = result.updatedAt }
                                    }
                                }.disabled(model.busy)
                                if let lastUpload { Text("Simulated location updated " + lastUpload).font(.caption) }
                            }
                            Text("Only synthetic coordinates are sent. No background or device GPS access.").font(.caption).foregroundStyle(.secondary)
                        }
                        NavigationLink("Application and vehicles") { DriverApplicationScreen() }
                    }
                    if let ride { activeTrip(ride) }
                    if overview.application?.status == "approved" && overview.application?.mode == "driver" && overview.application?.online == true {
                        HStack {
                            Text("Incoming requests").font(.headline)
                            Spacer()
                            Button("Dispatch") {
                                Task {
                                    if await model.action({ try await model.api.driverDispatch() }) != nil { await refresh() }
                                }
                            }.disabled(model.busy)
                        }
                        if offers.isEmpty { EmptyPanel(title: "No requests", detail: "Book a ride as the fixture rider to test incoming offers.") }
                        ForEach(offers, id: \.id) { offer in offerCard(offer) }
                    }
                } else { EmptyPanel(title: "Driver profile", detail: "Refresh to load your application and availability.") }
                Panel {
                    Text("Earnings").font(.headline)
                    if let earnings {
                        Text(pkr(earnings.totalEarnings)).font(.largeTitle.bold())
                        Text("\(earnings.completedRides) completed rides • gross fares, not payouts").font(.caption).foregroundStyle(.secondary)
                        LabeledContent("Ride fares", value: pkr(earnings.rideEarnings))
                        LabeledContent("Pool fares", value: pkr(earnings.poolEarnings))
                    }
                    Button("Refresh earnings") { Task {
                        if let v = await model.action({ try await model.api.driverEarnings() }) { earnings = v }
                    } }.disabled(model.busy)
                }
                Panel {
                    Text("Reviews").font(.headline)
                    if let reviews {
                        if let avg = reviews.average { Label(avg.formatted(.number.precision(.fractionLength(1))) + " • \(reviews.ratingCount) reviews", systemImage: "star.fill") }
                        else { Text("Not rated yet").foregroundStyle(.secondary) }
                        ForEach(reviews.reviews, id: \.id) { rating in
                            Text("\(rating.stars)/5" + (rating.comment.map { " • " + $0 } ?? "")).font(.subheadline)
                        }
                    }
                    Button("Load reviews") { Task {
                        if let v = await model.action({ try await model.api.driverReviews() }) { reviews = v }
                    } }.disabled(model.busy)
                }
            }.padding(16)
        }.background(PinkTheme.background)
        .refreshable { await refresh() }
        .task(id: scenePhase) {
            guard scenePhase == .active else { pin = ""; return }
            await refresh()
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(10)) } catch { break }
                if !showPassenger, model.message == nil, await model.waitForQuota() { await refresh() }
            }
        }
        .sheet(isPresented: $showPassenger) {
            NavigationStack { RiderScreen().navigationTitle("Passenger mode").toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { showPassenger = false } }
            } }
        }
        .onDisappear { pin = ""; offers = [] }
    }

    @ViewBuilder private func activeTrip(_ ride: DTO.Ride) -> some View {
        TripMap(pickup: ride.pickup.coordinates, dropoff: ride.dropoff.coordinates, polyline: ride.polyline)
        Panel {
            HStack { Text(ride.bookingCode).font(.headline); Spacer(); StatusPill(status: ride.status) }
            Text(ride.pickup.address + " → " + ride.dropoff.address)
            Text(pkr(ride.fare)).font(.title.bold())
            if let rider = ride.rider { Label(rider.name, systemImage: "person.crop.circle") }
            if ["driver_assigned", "accepted"].contains(ride.status) {
                Button("Heading to pickup") { Task { await tripAction(ride, "arriving") } }.buttonStyle(PinkPrimary())
            } else if ride.status == "driver_arriving" {
                Button("Arrived at pickup") { Task { await tripAction(ride, "arrived") } }.buttonStyle(PinkPrimary())
            } else if ride.status == "arrived" {
                SecureField("Rider's 4-digit PIN", text: $pin).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                Button("Verify PIN and start") {
                    Task {
                        let entered = pin; pin = ""
                        if let v = await model.action({ try await model.api.startRide(id: ride.id, .init(pin: entered)) }) { self.ride = v }
                    }
                }.buttonStyle(PinkPrimary()).disabled(!pinValid(pin))
            } else if ["ride_started", "in_progress"].contains(ride.status) {
                Button("Complete fixture trip") { Task { await tripAction(ride, "complete") } }.buttonStyle(PinkPrimary())
            }
        }.disabled(model.busy)
    }
    private func offerCard(_ offer: DTO.DriverOffersOffersItem) -> some View {
        Panel {
            HStack { Text(offer.vehicle.capitalized).font(.headline); Spacer(); StatusPill(status: offer.negotiationState) }
            Text(offer.pickup + " → " + offer.dropoff)
            Text("Requested fare " + pkr(offer.fare)).font(.title3.bold())
            if offer.negotiated {
                if let limits = offer.limits, limits.minimumFare <= limits.maximumFare {
                    Text("Allowed \(pkr(limits.minimumFare)) – \(pkr(limits.maximumFare))").font(.caption)
                    HStack {
                        TextField("Quote PKR", text: $quote).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                        Button("Quote") {
                            if let value = Int(quote) { Task { await negotiate(offer, "driver_quote", value) } }
                        }.disabled(!(limits.minimumFare...limits.maximumFare).contains(Int(quote) ?? 0))
                    }
                }
                if offer.negotiationState == "rider_countered", let counter = wholeFare(offer.counterFare) {
                    Button("Accept counter " + pkr(counter)) { Task { await negotiate(offer, "driver_accept_counter", counter) } }.buttonStyle(PinkPrimary())
                }
                Button("Decline", role: .destructive) { Task { await negotiate(offer, "decline", nil) } }
            } else {
                Text("Legacy offer").font(.caption)
                Button("Decline legacy offer", role: .destructive) {
                    Task {
                        if await model.action({ try await model.api.respondLegacyOffer(id: offer.id, .init(rideId: offer.rideId, accept: false)) }) != nil { await refresh() }
                    }
                }
                Text("Legacy accept is not exercised by this fixture.").font(.caption).foregroundStyle(.secondary)
            }
        }.disabled(model.busy)
    }
    private func negotiate(_ offer: DTO.DriverOffersOffersItem, _ action: String, _ fare: Int?) async {
        if await model.action({ try await model.api.negotiateOffer(id: offer.id, .init(rideId: offer.rideId, action: action, fare: fare)) }) != nil {
            quote = ""; await refresh()
        }
    }
    private func tripAction(_ ride: DTO.Ride, _ action: String) async {
        if let result = await model.action({ try await model.api.driverRideStatus(id: ride.id, .init(action: action)) }) {
            self.ride = result; pin = ""; if result.terminal { await refresh() }
        }
    }
    private func mutate(_ work: () async throws -> DTO.DriverApplication) async {
        if await model.action(work) != nil { await refresh() }
    }
    private func refresh() async {
        guard let value = await model.action({ try await model.api.driverOverview() }) else { offers = []; pin = ""; return }
        overview = value
        if let active = await model.action({ try await model.api.activeDriverRide() }) { ride = active.ride }
        if value.application?.status == "approved", value.application?.mode == "driver", value.application?.online == true {
            if let list = await model.action({ try await model.api.driverOffers() }) { offers = list.offers }
        } else { offers = []; lastUpload = nil }
    }
}

/// Fixture onboarding uses prefilled synthetic identity only; document uploads stay disabled.
struct DriverApplicationScreen: View {
    @EnvironmentObject var model: AppModel
    @State private var overview: DTO.DriverOverview?
    @State private var accepted = false
    @State private var kind = "car"
    @State private var make = "Example"
    @State private var carModel = "Car"
    @State private var year = "2025"
    @State private var registration = "TEST-123"
    @State private var color = "Pink"
    @State private var vehicleID = newID()
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Panel {
                    Text("Driver application").font(.headline)
                    if let app = overview?.application {
                        Text(app.fullName); StatusPill(status: app.status)
                        Text("Licence: " + (app.licenceExpiry ?? "Not provided"))
                        Text("Identity: " + (app.cnicMasked ?? "Not provided"))
                    } else {
                        Text("Only the applicant fixture account can submit the sample identity. Do not enter real ID documents.")
                            .font(.subheadline).foregroundStyle(.secondary)
                        Button("Register synthetic driver") { Task { await register() } }
                            .buttonStyle(PinkPrimary()).disabled(model.busy || model.me?.userId != "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa")
                    }
                }
                if let overview, overview.application != nil {
                    Panel {
                        Text("Vehicles").font(.headline)
                        ForEach(overview.vehicles, id: \.id) { v in
                            Label((v.name ?? v.kind.capitalized) + " • " + v.registration, systemImage: "car")
                        }
                        if overview.application?.status == "incomplete" || overview.application?.status == "info_requested" {
                            Picker("Vehicle", selection: $kind) { ForEach(["car", "scooty", "bike"], id: \.self) { Text($0.capitalized).tag($0) } }
                            TextField("Make", text: $make); TextField("Model", text: $carModel)
                            TextField("Model year", text: $year).keyboardType(.numberPad)
                            TextField("Fixture registration", text: $registration); TextField("Color", text: $color)
                            Button("Save vehicle") { Task {
                                guard let modelYear = Int(year) else { return }
                                if await model.action({ try await model.api.saveVehicle(.init(vehicleId: vehicleID, kind: kind, make: make, model: carModel, modelYear: modelYear, color: color, registration: registration)) }) != nil {
                                    vehicleID = newID(); await load()
                                }
                            } }.buttonStyle(PinkPrimary()).disabled(model.busy || Int(year) == nil)
                        }
                    }
                    Panel {
                        Text("Documents").font(.headline)
                        ForEach(overview.documents, id: \.id) { d in
                            HStack { Text(d.type.replacingOccurrences(of: "_", with: " ")); Spacer(); StatusPill(status: d.verified ? "verified" : "pending review") }
                        }
                        Text("Uploads and real verification require separate backend approval. This fixture contains seeded documents.")
                            .font(.caption).foregroundStyle(.secondary)
                        if overview.application?.status == "incomplete" || overview.application?.status == "info_requested" {
                            Toggle("I confirm the synthetic application and all test declarations", isOn: $accepted)
                            Button("Submit fixture application") {
                                Task {
                                    if await model.action({ try await model.api.submitDriver(.init(correct: true, terms: true, background: true, guidelines: true)) }) != nil { accepted = false; await load() }
                                }
                            }.buttonStyle(PinkPrimary()).disabled(!accepted || model.busy)
                        }
                    }
                }
            }.padding(16)
        }.background(PinkTheme.background).navigationTitle("Application")
            .task { await load() }.refreshable { await load() }
    }
    private func load() async {
        if let result = await model.action({ try await model.api.driverOverview() }) { overview = result }
    }
    private func register() async {
        let body = DTO.RegisterDriver(fullName: "Fixture Applicant", guardianName: nil, dateOfBirth: "1990-01-01", gender: "female",
               phone: "+923000000000", email: "applicant@example.test", homeAddress: "Fixture address", city: "Lahore",
               emergencyContactName: "Fixture contact", emergencyContactPhone: "+923000000000", cnic: "0000000000000",
               licenceNo: "TEST-LICENCE", licenceExpiry: "2035-12-31", licenceCategory: "Car")
        if await model.action({ try await model.api.registerDriver(body) }) != nil { await load() }
    }
}
