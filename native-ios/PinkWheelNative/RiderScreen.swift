import SwiftUI

struct RoutePicker: View {
    @EnvironmentObject var model: AppModel
    @Binding var pickup: DTO.Point
    @Binding var dropoff: DTO.Point
    @Binding var pickupLabel: String
    @Binding var dropoffLabel: String
    @State private var query = ""
    @State private var selectingPickup = true
    @State private var suggestions: [DTO.AutocompleteSuggestionsItem] = []
    @State private var sessionToken = newID()

    var body: some View {
        Panel {
            HStack { Image(systemName: "circle.fill").foregroundStyle(PinkTheme.accent); Text(pickupLabel); Spacer() }
            Divider()
            HStack { Image(systemName: "mappin.circle.fill").foregroundStyle(.primary); Text(dropoffLabel); Spacer() }
            Picker("Search for", selection: $selectingPickup) {
                Text("Pickup").tag(true); Text("Drop-off").tag(false)
            }.pickerStyle(.segmented)
            HStack {
                TextField("Search fixture places", text: $query).textFieldStyle(.roundedBorder)
                Button("Search") {
                    Task {
                        if let value = await model.action({ try await model.api.autocomplete(.init(input: query, sessionToken: sessionToken, near: pickup)) }) {
                            suggestions = value.suggestions
                        }
                    }
                }.disabled(query.count < 2 || query.count > 120 || model.busy)
            }
            ForEach(suggestions, id: \.placeId) { item in
                Button {
                    Task {
                        if let place = await model.action({ try await model.api.placeDetails(.init(placeId: item.placeId, sessionToken: sessionToken)) }) {
                            let p = DTO.Point(lat: place.lat, lng: place.lng)
                            if selectingPickup { pickup = p; pickupLabel = place.address }
                            else { dropoff = p; dropoffLabel = place.address }
                            sessionToken = newID(); suggestions = []; query = ""
                        }
                    }
                } label: {
                    VStack(alignment: .leading) {
                        Text(item.main).font(.headline); Text(item.secondary).font(.caption).foregroundStyle(.secondary)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.plain).disabled(model.busy)
            }
            Button("Use sample Lahore route", systemImage: "location") {
                pickup = FixtureConfiguration.pickup; dropoff = FixtureConfiguration.dropoff
                pickupLabel = "Fixture pickup • Lahore"; dropoffLabel = "Fixture drop-off • Lahore"
                suggestions = []; query = ""
            }
            Text("Search returns two synthetic Lahore places. Use the sample route for a complete test.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}

struct RiderScreen: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var pickup = FixtureConfiguration.pickup
    @State private var dropoff = FixtureConfiguration.dropoff
    @State private var pickupLabel = "Fixture pickup • Lahore"
    @State private var dropoffLabel = "Fixture drop-off • Lahore"
    @State private var vehicle = "car"
    @State private var estimate: DTO.Estimate?
    @State private var proposed = 750
    @State private var pendingBooking: DTO.BookingRequest?
    @State private var ride: DTO.Ride?
    @State private var offers: [DTO.RiderOffersOffersItem] = []
    @State private var location: DTO.TrackingLocation?
    @State private var nearby: [DTO.Point] = []
    @State private var pin: String?
    @State private var confirmCancel = false
    @State private var counter = ""
    @State private var loaded = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let ride {
                    rideContent(ride)
                } else if loaded {
                    Text("Where are you going?").font(.title2.bold())
                    TripMap(pickup: pickup, dropoff: dropoff, polyline: estimate?.route.polyline, nearby: nearby)
                    RoutePicker(pickup: $pickup, dropoff: $dropoff, pickupLabel: $pickupLabel, dropoffLabel: $dropoffLabel)
                        .disabled(pendingBooking != nil || model.busy)
                    Panel {
                        Text("Choose vehicle").font(.headline)
                        HStack(spacing: 8) {
                            ForEach(["car", "scooty", "bike"], id: \.self) { type in
                                Button { vehicle = type } label: {
                                    VStack(spacing: 8) {
                                        Image(systemName: type == "car" ? "car.side.fill" : "bicycle").font(.title2)
                                        Text(type.capitalized).font(.subheadline.weight(.medium))
                                    }.frame(maxWidth: .infinity, minHeight: 64)
                                        .background(vehicle == type ? PinkTheme.soft : PinkTheme.background, in: RoundedRectangle(cornerRadius: 12))
                                }.buttonStyle(.plain).accessibilityAddTraits(vehicle == type ? [.isSelected] : [])
                            }
                        }.disabled(pendingBooking != nil || model.busy)
                        if let estimate {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text("Recommended fare").font(.caption).foregroundStyle(.secondary)
                                    Text(pkr(estimate.recommendedFare)).font(.title.bold())
                                }
                                Spacer()
                                VStack(alignment: .trailing) {
                                    Text("\(estimate.route.distanceKm.formatted()) km")
                                    Text("\(estimate.route.durationMin) min")
                                }.font(.subheadline).foregroundStyle(.secondary)
                            }
                            Stepper("Your offer: \(pkr(proposed))", value: $proposed,
                                    in: estimate.minimumFare...estimate.maximumFare, step: 1)
                                .disabled(pendingBooking != nil || model.busy)
                            Text("Allowed \(pkr(estimate.minimumFare)) – \(pkr(estimate.maximumFare))").font(.caption).foregroundStyle(.secondary)
                            Button(pendingBooking == nil ? "Find drivers" : "Retry same booking") {
                                Task { await book(estimate) }
                            }.buttonStyle(PinkPrimary()).disabled(model.busy)
                            if pendingBooking != nil {
                                Text("The booking may have been received. Retry uses the same ID; check for an active ride before changing the fare.")
                                    .font(.caption).foregroundStyle(.secondary)
                                Button("Check active ride and reset draft") { Task { await reconcileDraft() } }
                                    .disabled(model.busy)
                            }
                        } else {
                            Button("Get recommended fare") {
                                Task { await getEstimate() }
                            }.buttonStyle(PinkPrimary()).disabled(model.busy || pickup == dropoff)
                        }
                        Button("Show nearby fixture drivers") {
                            Task {
                                if let result = await model.action({ try await model.api.nearbyDrivers(pickup) }) {
                                    nearby = result.drivers.map { .init(lat: $0.lat, lng: $0.lng) }
                                }
                            }
                        }.disabled(model.busy)
                    }
                } else {
                    ProgressView("Loading rides…").frame(maxWidth: .infinity)
                    Button("Retry") { Task { await refresh() } }
                }
            }.padding(16)
        }
        .background(PinkTheme.background)
        .refreshable { await refresh() }
        .task(id: scenePhase) {
            guard scenePhase == .active else { location = nil; pin = nil; return }
            await refresh()
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(10)) } catch { break }
                if ride?.terminal == false, model.message == nil, await model.waitForQuota() { await refresh() }
                else if ride == nil, !loaded, model.message == nil, await model.waitForQuota() { await refresh() }
            }
        }
        .onDisappear { location = nil; pin = nil; offers = [] }
        .onChange(of: pickup) { _, _ in estimate = nil; nearby = [] }
        .onChange(of: dropoff) { _, _ in estimate = nil }
        .onChange(of: vehicle) { _, _ in estimate = nil }
        .confirmationDialog("Cancel this fixture ride?", isPresented: $confirmCancel) {
            Button("Cancel ride", role: .destructive) {
                if let ride { Task {
                    if let updated = await model.action({ try await model.api.cancelRide(id: ride.id) }) { self.ride = updated; pin = nil; location = nil }
                } }
            }
        }
    }

    @ViewBuilder private func rideContent(_ ride: DTO.Ride) -> some View {
        TripMap(pickup: ride.pickup.coordinates, dropoff: ride.dropoff.coordinates,
                driver: location.map { .init(lat: $0.lat, lng: $0.lng) }, polyline: ride.polyline)
        Panel {
            HStack { Text(ride.bookingCode).font(.headline); Spacer(); StatusPill(status: ride.status) }
            Text(ride.pickup.address + " → " + ride.dropoff.address).font(.subheadline)
            if ride.searching {
                Text("Looking for drivers").font(.headline)
                Text("Proposed fare: " + pkr(ride.proposedFare ?? ride.fare)).foregroundStyle(.secondary)
                Button("Refresh driver search") {
                    Task {
                        if let newRide = await model.action({ try await model.api.refreshDispatch(id: ride.id) }) { self.ride = newRide; await refresh() }
                    }
                }.disabled(model.busy)
            } else {
                Text(pkr(ride.fare)).font(.title.bold())
                if let driver = ride.driver {
                    Label(driver.name ?? "Assigned driver", systemImage: "person.crop.circle")
                    Text([driver.vehicle, driver.plate].compactMap { $0 }.joined(separator: " • ")).font(.subheadline)
                }
                if !ride.terminal {
                    Text(location == nil ? "No current driver location" : "Last fixture location: \(location?.updatedAt ?? "")")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            if ride.canShowPIN {
                if let pin {
                    Text("Show only to your assigned driver").font(.caption)
                    Text(pin).font(.system(.largeTitle, design: .monospaced).bold()).privacySensitive()
                    Button("Hide PIN") { self.pin = nil }
                } else {
                    Button("Reveal trip PIN") {
                        Task { if let result = await model.action({ try await model.api.getRiderPin(id: ride.id) }) { pin = result.pin } }
                    }.disabled(model.busy)
                }
            }
            if ride.canCancel {
                Button("Cancel ride", role: .destructive) { confirmCancel = true }.disabled(model.busy)
            }
            if ride.terminal {
                Button("Book another ride") { self.ride = nil; pendingBooking = nil; estimate = nil; loaded = true }
                    .buttonStyle(PinkPrimary())
            }
        }
        if ride.searching {
            Text("Driver offers").font(.headline)
            if offers.isEmpty { EmptyPanel(title: "Waiting for a quote", detail: "Sign in as the fixture driver on another simulator to send an offer.") }
            ForEach(offers, id: \.id) { offer in
                Panel {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(offer.driverName).font(.headline)
                            Text(offer.vehicleName + " • \(offer.pickupDistanceKm.formatted()) km away").font(.caption)
                        }
                        Spacer()
                        if let rating = offer.driverRating { Label(rating.formatted(.number.precision(.fractionLength(1))), systemImage: "star.fill").font(.caption) }
                    }
                    if let quote = offer.quoteFare { Text(pkr(quote)).font(.title2.bold()) }
                    StatusPill(status: offer.negotiationState)
                    if offer.negotiationState == "driver_quoted", let quote = wholeFare(offer.quoteFare) {
                        Button("Accept " + pkr(quote)) { Task { await negotiate(ride, offer, "rider_accept", quote) } }.buttonStyle(PinkPrimary())
                        HStack {
                            TextField("Counter fare (PKR)", text: $counter).keyboardType(.numberPad).textFieldStyle(.roundedBorder)
                            Button("Counter") {
                                if let fare = Int(counter), fare > 0 { Task { await negotiate(ride, offer, "rider_counter", fare) } }
                            }.disabled((Int(counter) ?? 0) < 1)
                        }
                    }
                    Button("Decline", role: .destructive) { Task { await negotiate(ride, offer, "decline", nil) } }
                }.disabled(model.busy)
            }
        }
        if ride.status == "completed" { RatingEditor(id: ride.id, pool: false) }
    }

    private func getEstimate() async {
        let request = DTO.RouteRequest(pickup: pickup, dropoff: dropoff, vehicle: vehicle)
        if let result = await model.action({ try await model.api.estimateFare(request) }) {
            guard result.minimumFare <= result.recommendedFare, result.recommendedFare <= result.maximumFare else { model.message = "Invalid fare range."; return }
            estimate = result; proposed = result.recommendedFare
        }
    }
    private func book(_ estimate: DTO.Estimate) async {
        let body = pendingBooking ?? DTO.BookingRequest(rideId: newID(), pickup: pickup, dropoff: dropoff,
                           vehicle: vehicle, expectedRecommendedFare: estimate.recommendedFare, proposedFare: proposed)
        pendingBooking = body
        if let result = await model.action({ try await model.api.createRide(body) }) {
            ride = result; pendingBooking = nil; await refresh()
        }
    }
    private func reconcileDraft() async {
        if let result = await model.action({ try await model.api.activeRiderRide() }) {
            if let active = result.ride { ride = active }
            pendingBooking = nil; estimate = nil
        }
    }
    private func negotiate(_ ride: DTO.Ride, _ offer: DTO.RiderOffersOffersItem, _ action: String, _ fare: Int?) async {
        if await model.action({ try await model.api.negotiateOffer(id: offer.id, .init(rideId: ride.id, action: action, fare: fare)) }) != nil {
            counter = ""; await refresh()
        }
    }
    private func refresh() async {
        guard let result = await model.action({ try await model.api.activeRiderRide() }) else { location = nil; pin = nil; offers = []; return }
        loaded = true
        if let active = result.ride { ride = active; pendingBooking = nil }
        else if let previous = ride, !previous.terminal {
            if let updated = await model.action({ try await model.api.getRide(id: previous.id) }) { ride = updated }
            else { location = nil; pin = nil; offers = []; return }
        }
        guard let ride else { return }
        if !ride.canShowPIN { pin = nil }
        if ride.searching {
            location = nil
            if let result = await model.action({ try await model.api.riderOffers(id: ride.id) }) { offers = result.offers }
        } else {
            offers = []; location = nil
            if !ride.terminal, let result = await model.action({ try await model.api.trackRide(id: ride.id) }) {
                location = result.location
            }
        }
    }
}
