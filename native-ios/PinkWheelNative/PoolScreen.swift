import SwiftUI

struct PoolScreen: View {
    @EnvironmentObject var model: AppModel
    @State private var routes: [DTO.PoolRoute] = []
    @State private var owned: [DTO.PoolRoute] = []
    @State private var seats: [DTO.PoolSeat] = []
    @State private var passengers = 1
    @State private var filtered = false
    @State private var truncated = false
    @State private var pickup = FixtureConfiguration.pickup
    @State private var dropoff = FixtureConfiguration.dropoff
    @State private var pickupLabel = "Fixture pickup • Lahore"
    @State private var dropoffLabel = "Fixture drop-off • Lahore"

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Share your journey").font(.title2.bold())
                TripMap(pickup: pickup, dropoff: dropoff)
                if model.isDriver {
                    NavigationLink { PoolCreateScreen() } label: { Label("Publish a fixture route", systemImage: "plus.circle.fill").frame(maxWidth: .infinity) }
                        .buttonStyle(PinkPrimary())
                    Text("My routes").font(.headline)
                    if owned.isEmpty { EmptyPanel(title: "No published routes", detail: "Create a sample route to test the driver flow.") }
                    ForEach(owned, id: \.id) { route in routeLink(route) }
                }
                RoutePicker(pickup: $pickup, dropoff: $dropoff, pickupLabel: $pickupLabel, dropoffLabel: $dropoffLabel)
                Panel {
                    Text("Find a shared ride").font(.headline)
                    Text("Departure: " + FixtureConfiguration.date + " (fixture clock)").font(.caption)
                    Stepper("\(passengers) seat(s)", value: $passengers, in: 1...6)
                    Button("Search matching routes") {
                        Task {
                            if let result = await model.action({ try await model.api.searchPoolRoutes(.init(
                                pickup: pickup, dropoff: dropoff, departureDate: FixtureConfiguration.date, seats: passengers)) }) {
                                routes = result.matches.map(\.route); truncated = result.truncated; filtered = true
                            }
                        }
                    }.buttonStyle(PinkPrimary()).disabled(model.busy || pickup == dropoff)
                    if filtered { Button("Show all routes") { Task { await load() } } }
                }
                Text(filtered ? "Matching routes" : "Available routes").font(.headline)
                if routes.isEmpty { EmptyPanel(title: "No routes found", detail: "Create a route as the fixture driver, then search from the rider account.") }
                ForEach(routes, id: \.id) { route in routeLink(route) }
                if truncated { Text("The server returned a limited result set.").font(.caption) }
                Text("My seat requests").font(.headline)
                if seats.isEmpty { Text("No seat requests yet.").foregroundStyle(.secondary) }
                ForEach(seats, id: \.id) { seat in
                    NavigationLink { PoolDetailScreen(id: seat.routeId, pickup: seat.pickup ?? pickup, dropoff: seat.dropoff ?? dropoff) } label: {
                        Panel {
                            HStack { Text("\(seat.seats) seat(s) • " + pkr(seat.fare)).font(.headline); Spacer(); StatusPill(status: seat.status) }
                            Text(seat.pickupAddress + " → " + seat.dropoffAddress).font(.caption)
                        }
                    }.buttonStyle(.plain)
                }
            }.padding(16)
        }.background(PinkTheme.background).task { await load() }.refreshable { await load() }
        .onChange(of: pickup) { _, _ in filtered = false }
        .onChange(of: dropoff) { _, _ in filtered = false }
    }
    private func routeLink(_ route: DTO.PoolRoute) -> some View {
        NavigationLink { PoolDetailScreen(id: route.id, pickup: pickup, dropoff: dropoff) } label: {
            Panel {
                HStack { Text(route.driverFirstName + " • " + route.vehicleLabel).font(.headline); Spacer(); StatusPill(status: route.status) }
                Text(route.startAddress + " → " + route.destinationAddress)
                HStack {
                    Text(pkr(route.pricePerSeat) + "/seat").font(.headline); Spacer()
                    Text("\(route.availableSeats) seats").font(.caption)
                }
                Text(route.departureDate + " • " + route.departureTime).font(.caption).foregroundStyle(.secondary)
            }
        }.buttonStyle(.plain)
    }
    private func load() async {
        if let result = await model.action({ try await model.api.listPoolRoutes() }) {
            routes = result.routes; truncated = result.truncated; filtered = false
        }
        if let result = await model.action({ try await model.api.myPoolSeats() }) { seats = result.seats }
        if model.isDriver, let result = await model.action({ try await model.api.myPoolRoutes() }) { owned = result.routes }
    }
}

struct PoolCreateScreen: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var vehicles: [DTO.Vehicle] = []
    @State private var selected = ""
    @State private var pickup = FixtureConfiguration.pickup
    @State private var dropoff = FixtureConfiguration.dropoff
    @State private var pickupLabel = "Fixture pickup • Lahore"
    @State private var dropoffLabel = "Fixture drop-off • Lahore"
    @State private var time = "13:00"
    @State private var seats = 3
    @State private var price = 300
    @State private var pending: DTO.PoolCreate?
    @State private var created: DTO.PoolRoute?
    private var vehicle: DTO.Vehicle? { vehicles.first { $0.id == selected } }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let created {
                    Panel { Text("Route published in fixture").font(.headline); StatusPill(status: created.status)
                        NavigationLink("Manage route") { PoolDetailScreen(id: created.id, pickup: pickup, dropoff: dropoff) }
                        Button("Done") { dismiss() }.buttonStyle(PinkPrimary())
                    }
                } else {
                    TripMap(pickup: pickup, dropoff: dropoff)
                    RoutePicker(pickup: $pickup, dropoff: $dropoff, pickupLabel: $pickupLabel, dropoffLabel: $dropoffLabel).disabled(pending != nil)
                    Panel {
                        Picker("Vehicle", selection: $selected) {
                            Text("Select vehicle").tag("")
                            ForEach(vehicles, id: \.id) { Text($0.name ?? $0.kind).tag($0.id) }
                        }
                        Text("Date: " + FixtureConfiguration.date).font(.caption)
                        TextField("Time HH:mm (PKT)", text: $time).textFieldStyle(.roundedBorder)
                        Stepper("Seats: \(seats)", value: $seats, in: 1...6)
                        Stepper("Price per seat: " + pkr(price), value: $price, in: 50...20000, step: 50)
                    }.disabled(pending != nil || model.busy)
                    Button(pending == nil ? "Publish route" : "Retry identical route") {
                        Task { await publishRoute() }
                    }.buttonStyle(PinkPrimary()).disabled(model.busy || vehicle == nil || pickup == dropoff || (vehicle?.kind != "car" && seats != 1))
                    if pending != nil {
                        Text("Retry uses the same ID. Open My routes to reconcile before starting a different draft.").font(.caption)
                    }
                }
            }.padding(16)
        }.background(PinkTheme.background).navigationTitle("Publish route")
        .task {
            if let result = await model.action({ try await model.api.driverOverview() }) {
                vehicles = result.vehicles; selected = vehicles.first?.id ?? ""
                if vehicle?.kind != "car" { seats = 1 }
            }
        }
        .onChange(of: selected) { _, _ in if vehicle?.kind != "car" { seats = 1 } }
    }
    private func publishRoute() async {
        let body = pending ?? DTO.PoolCreate(routeId: newID(), vehicleId: selected, pickup: pickup, dropoff: dropoff,
                   departureDate: FixtureConfiguration.date, departureTime: time, flexibleMinutes: 10,
                   totalSeats: seats, pricePerSeat: price, maxRouteDeviationKm: 2, notes: nil)
        pending = body
        if let result = await model.action({ try await model.api.createPoolRoute(body) }) { created = result; pending = nil }
    }
}

struct PoolDetailScreen: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    let id: String
    let pickup: DTO.Point
    let dropoff: DTO.Point
    @State private var detail: DTO.PoolDetail?
    @State private var requests: [DTO.PoolSeat] = []
    @State private var numberSeats = 1
    @State private var pending: DTO.PoolSeatRequest?
    @State private var pins: [String: String] = [:]
    @State private var revealed: [String: String] = [:]
    @State private var edit = false
    @State private var newPrice = 300
    @State private var newSeats = 3
    @State private var newTime = "13:00"
    @State private var confirmCancel = false
    private var accepted: [DTO.PoolSeat] { requests.filter { $0.status == "accepted" } }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let detail {
                    let route = detail.route
                    TripMap(pickup: route.start, dropoff: route.destination, polyline: route.polyline)
                    Panel {
                        HStack { Text(route.vehicleLabel).font(.headline); Spacer(); StatusPill(status: route.status) }
                        Text(route.startAddress + " → " + route.destinationAddress)
                        Text(route.departureDate + " • " + route.departureTime)
                        Text(pkr(route.pricePerSeat) + "/seat").font(.title.bold())
                        Text("\(route.availableSeats) of \(route.totalSeats) seats available")
                    }
                    if detail.isOwner { ownerContent(route) }
                    else { riderContent(detail) }
                } else { ProgressView("Loading route…"); Button("Retry") { Task { await load() } } }
            }.padding(16)
        }.background(PinkTheme.background)
        .navigationTitle("Route details")
        .refreshable { await load() }
        .task(id: scenePhase) {
            guard scenePhase == .active else { revealed = [:]; pins = [:]; return }
            await load()
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(15)) } catch { break }
                if !edit, model.message == nil, await model.waitForQuota() { await load() }
            }
        }
        .onDisappear { revealed = [:]; pins = [:] }
        .confirmationDialog("Cancel this fixture route?", isPresented: $confirmCancel) {
            Button("Cancel route", role: .destructive) { Task { await changeStatus("cancel") } }
        }
    }

    @ViewBuilder private func riderContent(_ detail: DTO.PoolDetail) -> some View {
        let route = detail.route
        if ["open", "almost_full"].contains(route.status), route.availableSeats > 0,
           !detail.mySeats.contains(where: { ["pending", "accepted"].contains($0.status) }) {
            Panel {
                Stepper("Seats requested: \(numberSeats)", value: $numberSeats, in: 1...6)
                    .disabled(pending != nil)
                Text("Total: " + pkr(route.pricePerSeat * numberSeats)).font(.headline)
                Text("Emergency contact is a synthetic fixture number, not a real contact.").font(.caption)
                Button(pending == nil ? "Request seats" : "Retry same seat request") {
                    Task { await book(route) }
                }.buttonStyle(PinkPrimary()).disabled(model.busy || numberSeats > route.availableSeats)
                if pending != nil { Button("Refresh seat status") { Task { await load() } } }
            }
        }
        ForEach(detail.mySeats, id: \.id) { seat in
            Panel {
                HStack { Text("\(seat.seats) seat(s) • " + pkr(seat.fare)).font(.headline); Spacer(); StatusPill(status: seat.status) }
                if seat.status == "accepted" && ["open", "almost_full", "full"].contains(route.status) {
                    if let pin = revealed[seat.id] {
                        Text(pin).font(.system(.largeTitle, design: .monospaced).bold()).privacySensitive()
                        Button("Hide PIN") { revealed[seat.id] = nil }
                    } else {
                        Button("Reveal seat PIN") { Task {
                            if let result = await model.action({ try await model.api.poolSeatPin(id: seat.id) }) { revealed[seat.id] = result.pin }
                        } }.disabled(model.busy)
                    }
                }
                if ["pending","accepted"].contains(seat.status), ["open","almost_full","full"].contains(route.status) {
                    Button("Cancel seats", role: .destructive) { Task { await respond(seat.id, "cancel") } }.disabled(model.busy)
                }
            }
            if seat.status == "completed" { RatingEditor(id: seat.id, pool: true) }
        }
    }
    @ViewBuilder private func ownerContent(_ route: DTO.PoolRoute) -> some View {
        if ["open","almost_full","full"].contains(route.status) {
            Panel {
                if edit {
                    TextField("Departure HH:mm", text: $newTime)
                    Stepper("Seats: \(newSeats)", value: $newSeats, in: 1...6)
                    Stepper("Price: " + pkr(newPrice), value: $newPrice, in: 50...20000, step: 50)
                    Button("Save route changes") { Task {
                        if await model.action({ try await model.api.editPoolRoute(id: id, .init(departureDate: route.departureDate, departureTime: newTime, pricePerSeat: newPrice, totalSeats: newSeats)) }) != nil { edit = false; await load() }
                    } }.buttonStyle(PinkPrimary()).disabled(model.busy)
                    Button("Discard edits") { edit = false }
                } else {
                    Button("Edit route") { edit = true; newPrice = route.pricePerSeat; newSeats = route.totalSeats; newTime = String(route.departureTime.prefix(5)) }
                        .disabled(!accepted.isEmpty || model.busy)
                }
                Button("Cancel route", role: .destructive) { confirmCancel = true }.disabled(model.busy)
            }
        }
        Text("Passenger requests").font(.headline)
        if requests.isEmpty { EmptyPanel(title: "No seat requests", detail: "Open this route from the fixture rider account to test booking.") }
        ForEach(requests, id: \.id) { seat in
            Panel {
                HStack { Text(seat.riderFirstName).font(.headline); Spacer(); StatusPill(status: seat.status) }
                Text("\(seat.seats) seat(s) • " + pkr(seat.fare)).font(.subheadline)
                if seat.status == "pending" && ["open","almost_full","full"].contains(route.status) {
                    Button("Accept request") { Task { await respond(seat.id, "accept") } }.buttonStyle(PinkPrimary())
                    Button("Decline", role: .destructive) { Task { await respond(seat.id, "decline") } }
                } else if seat.status == "accepted" && ["open","almost_full","full"].contains(route.status) {
                    SecureField("Passenger PIN", text: Binding(get: { pins[seat.id] ?? "" }, set: { pins[seat.id] = $0 }))
                        .keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                }
            }.disabled(model.busy)
        }
        if ["open","almost_full","full"].contains(route.status) {
            Button("Verify all PINs and start pool") { Task { await changeStatus("start") } }
                .buttonStyle(PinkPrimary()).disabled(model.busy || accepted.isEmpty || !accepted.allSatisfy { pinValid(pins[$0.id] ?? "") })
        } else if route.status == "started" {
            Button("Complete pool") { Task { await changeStatus("complete") } }.buttonStyle(PinkPrimary()).disabled(model.busy)
        }
    }
    private func book(_ route: DTO.PoolRoute) async {
        let body = pending ?? DTO.PoolSeatRequest(seatId: newID(), pickup: pickup, dropoff: dropoff, seats: numberSeats,
                         emergencyPhone: "+923000000000", expectedFare: route.pricePerSeat * numberSeats)
        pending = body
        if let result = await model.action({ try await model.api.requestPoolSeats(id: id, body) }) {
            pending = nil; await load()
            if result.fareChanged { model.message = "The saved fare changed to " + pkr(result.fare) + ". Review your seat request." }
        }
    }
    private func respond(_ seatID: String, _ action: String) async {
        if await model.action({ try await model.api.respondPoolSeat(id: seatID, .init(action: action)) }) != nil { pins[seatID] = nil; revealed[seatID] = nil; await load() }
    }
    private func changeStatus(_ action: String) async {
        let payload = action == "start" ? accepted.map { DTO.PoolStatusActionPinsItem(seatId: $0.id, pin: pins[$0.id] ?? "") } : []
        pins = [:]
        if await model.action({ try await model.api.poolStatus(id: id, .init(action: action, pins: payload)) }) != nil { await load() }
    }
    private func load() async {
        guard let result = await model.action({ try await model.api.poolDetail(id: id) }) else { revealed = [:]; pins = [:]; return }
        detail = result
        if let pending, result.mySeats.contains(where: { $0.id == pending.seatId }) { self.pending = nil }
        let visible = Set(result.mySeats.filter { $0.status == "accepted" && ["open","almost_full","full"].contains(result.route.status) }.map(\.id))
        revealed = revealed.filter { visible.contains($0.key) }
        if result.isOwner, let value = await model.action({ try await model.api.poolRequests(id: id) }) {
            requests = value.seats
            let eligible = Set(requests.filter { $0.status == "accepted" }.map(\.id))
            pins = pins.filter { eligible.contains($0.key) }
        }
    }
}
