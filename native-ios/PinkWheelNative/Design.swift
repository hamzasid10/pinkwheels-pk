import SwiftUI
import MapKit

enum PinkTheme {
    static let accent = Color(red: 0.79, green: 0.16, blue: 0.39)
    static let soft = Color(red: 0.91, green: 0.46, blue: 0.61).opacity(0.14)
    static let background = Color(uiColor: .systemGroupedBackground)
    static let surface = Color(uiColor: .secondarySystemGroupedBackground)
}

struct PinkPrimary: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 48)
            .padding(.horizontal, 14)
            .background(PinkTheme.accent.opacity(enabled ? (configuration.isPressed ? 0.75 : 1) : 0.35),
                        in: RoundedRectangle(cornerRadius: 14))
    }
}
struct Panel<Content: View>: View {
    let content: Content
    init(@ViewBuilder content: () -> Content) { self.content = content() }
    var body: some View {
        VStack(alignment: .leading, spacing: 12) { content }
            .frame(maxWidth: .infinity, alignment: .leading).padding(16)
            .background(PinkTheme.surface, in: RoundedRectangle(cornerRadius: 18))
    }
}
struct StatusPill: View {
    let status: String
    var body: some View {
        Text(status.replacingOccurrences(of: "_", with: " ").capitalized)
            .font(.caption.weight(.semibold)).padding(.horizontal, 10).padding(.vertical, 6)
            .foregroundStyle(PinkTheme.accent).background(PinkTheme.soft, in: Capsule())
    }
}
func pkr(_ amount: Int) -> String { "PKR " + amount.formatted() }
func pkr(_ amount: Double) -> String { "PKR " + amount.formatted(.number.precision(.fractionLength(0...2))) }
func pinValid(_ text: String) -> Bool {
    text.utf8.count == 4 && text.utf8.allSatisfy { (48...57).contains($0) }
}
func wholeFare(_ value: Double?) -> Int? {
    guard let value, value.isFinite, value >= 1, value <= 2147483647,
          value.rounded(.towardZero) == value else { return nil }
    return Int(value)
}
func newID() -> String { UUID().uuidString.lowercased() }
extension DTO.Point {
    var coordinate: CLLocationCoordinate2D { .init(latitude: lat, longitude: lng) }
}
extension DTO.Ride {
    var terminal: Bool { ["completed", "cancelled", "expired"].contains(status) }
    var searching: Bool { ["requested", "searching", "offered"].contains(status) }
    var canCancel: Bool { searching || ["accepted", "driver_assigned", "driver_arriving", "arrived"].contains(status) }
    var canShowPIN: Bool { ["driver_assigned", "accepted", "driver_arriving", "arrived"].contains(status) }
}

/// Bounds and maximum point count protect against corrupted encoded paths.
enum PolylineDecoder {
    static func decode(_ value: String) -> [DTO.Point] {
        let bytes = Array(value.utf8)
        guard bytes.count <= 100_000 else { return [] }
        var index = 0, lat = 0, lng = 0
        func next() -> Int? {
            var result = 0, shift = 0
            while index < bytes.count && shift <= 30 {
                let b = Int(bytes[index]) - 63
                index += 1
                guard (0...63).contains(b) else { return nil }
                result |= (b & 31) << shift
                if b < 32 { return (result & 1) == 1 ? ~(result >> 1) : result >> 1 }
                shift += 5
            }
            return nil
        }
        var points: [DTO.Point] = []
        while index < bytes.count && points.count < 10_000 {
            guard let x = next(), let y = next() else { return [] }
            lat += x; lng += y
            guard abs(lat) <= 9_000_000, abs(lng) <= 18_000_000 else { return [] }
            points.append(.init(lat: Double(lat) / 1e5, lng: Double(lng) / 1e5))
        }
        return index == bytes.count ? points : []
    }
}

struct TripMap: View {
    var pickup: DTO.Point? = nil
    var dropoff: DTO.Point? = nil
    var driver: DTO.Point? = nil
    var polyline: String? = nil
    var nearby: [DTO.Point] = []
    @State private var position: MapCameraPosition = .region(
        MKCoordinateRegion(center: FixtureConfiguration.pickup.coordinate,
                           span: MKCoordinateSpan(latitudeDelta: 0.08, longitudeDelta: 0.08)))
    var body: some View {
        Map(position: $position, interactionModes: [.pan, .zoom]) {
            if let pickup {
                Marker("Pickup", systemImage: "circle.fill", coordinate: pickup.coordinate).tint(PinkTheme.accent)
            }
            if let dropoff {
                Marker("Drop-off", systemImage: "flag.fill", coordinate: dropoff.coordinate).tint(.black)
            }
            if let driver {
                Annotation("Driver (fixture)", coordinate: driver.coordinate) {
                    Image(systemName: "car.fill").font(.title3).padding(9)
                        .foregroundStyle(.white).background(PinkTheme.accent, in: Circle())
                }
            }
            ForEach(nearby.indices, id: \.self) { i in
                Annotation("Approximate fixture driver", coordinate: nearby[i].coordinate) {
                    Image(systemName: "car.fill").font(.caption).foregroundStyle(PinkTheme.accent)
                }
            }
            if let polyline {
                let path = PolylineDecoder.decode(polyline)
                if path.count > 1 {
                    MapPolyline(coordinates: path.map(\.coordinate))
                        .stroke(PinkTheme.accent, lineWidth: 5)
                }
            }
        }
        .mapStyle(.standard(elevation: .flat))
        .frame(height: 280).clipShape(RoundedRectangle(cornerRadius: 20))
        .accessibilityLabel("Map of simulated pickup, destination and ride path")
    }
}

struct EmptyPanel: View {
    let title: String
    let detail: String
    var body: some View {
        Panel { Text(title).font(.headline); Text(detail).font(.subheadline).foregroundStyle(.secondary) }
    }
}

struct RatingEditor: View {
    @EnvironmentObject var model: AppModel
    let id: String
    let pool: Bool
    @State private var stars = 5
    @State private var comment = ""
    @State private var existing: DTO.Rating?
    @State private var loaded = false
    var body: some View {
        Panel {
            if !loaded { Button("Load rating") { Task { await load() } } }
            else if let existing {
                Label("Your rating: \(existing.stars)/5", systemImage: "star.fill")
                if let comment = existing.comment { Text(comment).font(.subheadline) }
            } else {
                Text("Rate your completed trip").font(.headline)
                HStack {
                    ForEach(1...5, id: \.self) { value in
                        Button { stars = value } label: {
                            Image(systemName: value <= stars ? "star.fill" : "star")
                                .font(.title2).frame(minWidth: 44, minHeight: 44)
                        }.buttonStyle(.plain).foregroundStyle(PinkTheme.accent)
                            .accessibilityLabel("\(value) stars")
                    }
                }
                TextField("Optional comment", text: $comment, axis: .vertical)
                    .textFieldStyle(.roundedBorder)
                Button("Submit rating") {
                    Task {
                        let body = DTO.RatingRequest(stars: stars, comment: comment.isEmpty ? nil : comment)
                        if let rating = await model.action({
                            if pool { return try await model.api.ratePool(id: id, body) }
                            return try await model.api.rateRide(id: id, body)
                        }) { existing = rating; comment = "" }
                    }
                }.buttonStyle(PinkPrimary()).disabled(model.busy || comment.count > 500)
            }
        }.task { await load() }
    }
    private func load() async {
        if let result = await model.action({
            if pool { return try await model.api.myPoolRating(id: id) }
            return try await model.api.myRideRating(id: id)
        }) { existing = result.rating; loaded = true }
    }
}
