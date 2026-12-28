import SwiftUI

@MainActor
final class AppModel: ObservableObject {
    let api: APIClient
    @Published private(set) var me: DTO.Me?
    @Published private(set) var busy = false
    @Published var message: String?
    @Published private(set) var restoring = true
    @Published private(set) var retryUntil: Date?
    private var accountVersion = 0

    init(api: APIClient = APIClient()) { self.api = api }

    func restore() async {
        defer { restoring = false }
        do { me = try await api.restore() }
        catch { message = error.localizedDescription }
    }
    func signIn(_ actor: String, otp: Bool = false) async {
        guard !busy else { return }
        busy = true; message = nil
        defer { busy = false }
        do { me = try await api.signIn(actor: actor, otp: otp); accountVersion += 1 }
        catch { message = error.localizedDescription }
    }
    func signOut() async {
        guard !busy else { return }
        busy = true; accountVersion += 1
        me = nil; message = nil; retryUntil = nil
        defer { busy = false }
        do { try await api.signOut() }
        catch { message = "Local sign-out attempted. " + error.localizedDescription }
    }
    func recover(_ error: Error) async {
        if Task.isCancelled || error is CancellationError { return }
        if let e = error as? APIError, e.status == 429 {
            retryUntil = Date().addingTimeInterval(Double(e.retryAfter ?? 60))
        }
        if !(await api.hasSession()), me != nil { me = nil; accountVersion += 1 }
        message = error.localizedDescription
    }
    func waitForQuota() async -> Bool {
        if let retryUntil, retryUntil > Date() { return false }
        return !Task.isCancelled
    }

    /// Serialize interactive actions. A response from a previous account is discarded.
    func action<T>(_ work: () async throws -> T) async -> T? {
        guard !busy else { return nil }
        if let retryUntil, retryUntil > Date() {
            message = "Please wait before trying another request."; return nil
        }
        let version = accountVersion
        busy = true; message = nil
        defer { busy = false }
        do {
            let result = try await work()
            guard version == accountVersion, !Task.isCancelled else { return nil }
            return result
        } catch { await recover(error); return nil }
    }
    func refreshProfile() async {
        if let value = await action({ try await api.getMe() }) { me = value }
    }
    var isDriver: Bool { me?.roles.contains("driver") == true }
}

@main
struct PinkWheelNativeApp: App {
    @StateObject private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase
    var body: some Scene {
        WindowGroup {
            Group {
                if model.restoring { ProgressView("Opening local session…") }
                else if let me = model.me {
                    Dashboard().id(me.userId)
                } else { SignInScreen() }
            }
            .environmentObject(model)
            .tint(PinkTheme.accent)
            .overlay(alignment: .top) {
                if scenePhase != .active {
                    Color(.systemBackground).overlay { Text("Pink Wheel").font(.headline) }.ignoresSafeArea()
                }
            }
            .alert("Pink Wheel", isPresented: Binding(
                get: { model.message != nil },
                set: { if !$0 { model.message = nil } }
            )) {
                Button("OK", role: .cancel) { model.message = nil }
            } message: { Text(model.message ?? "") }
            .task { await model.restore() }
        }
    }
}

struct SignInScreen: View {
    @EnvironmentObject var model: AppModel
    @State private var actor = "rider"
    @State private var otp = false
    @State private var otpRequested = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Spacer(minLength: 24)
                    HStack(spacing: 12) {
                        Image(systemName: "steeringwheel").font(.system(size: 38, weight: .medium))
                            .foregroundStyle(PinkTheme.accent)
                        Text("Pink Wheel").font(.largeTitle.bold())
                    }
                    Text("Your ride, your way.").font(.title2.weight(.semibold))
                    Text("Local development • synthetic accounts only").font(.subheadline).foregroundStyle(.secondary)
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Choose a test account").font(.headline)
                        ForEach(["rider", "driver", "applicant", "stranger"], id: \.self) { candidate in
                            Button {
                                actor = candidate; otpRequested = false
                            } label: {
                                HStack {
                                    Image(systemName: candidate == "driver" ? "car" : "person.crop.circle")
                                    VStack(alignment: .leading) {
                                        Text(candidate.capitalized).font(.headline)
                                        Text(FixtureConfiguration.email(candidate)).font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Image(systemName: actor == candidate ? "checkmark.circle.fill" : "circle")
                                }
                                .foregroundStyle(.primary)
                                .padding(14).background(actor == candidate ? PinkTheme.soft : PinkTheme.surface,
                                                         in: RoundedRectangle(cornerRadius: 14))
                            }.buttonStyle(.plain)
                        }
                    }
                    Toggle("Use simulated email code", isOn: $otp)
                        .onChange(of: otp) { _, _ in otpRequested = false }
                    if otp && !otpRequested {
                        Button("Request fixture code") {
                            Task {
                                if await model.action({ try await model.api.requestOtp(.init(email: FixtureConfiguration.email(actor), purpose: "signin")) }) != nil { otpRequested = true }
                            }
                        }.buttonStyle(PinkPrimary())
                    } else {
                        if otpRequested { Text("Fixture code: 123456").font(.subheadline) }
                        Button(model.busy ? "Signing in…" : "Continue") {
                            Task { await model.signIn(actor, otp: otp) }
                        }.buttonStyle(PinkPrimary())
                    }
                    Button("Test signup request") {
                        Task {
                            if await model.action({ try await model.api.signup(.init(email: "new@example.test", password: FixtureConfiguration.password, fullName: "Fixture account", phone: "+923000000000", role: "rider")) }) != nil {
                                model.message = "Signup request accepted by the fixture. It does not create a new login or send email."
                            }
                        }
                    }.font(.subheadline)
                    Text("No real email, password, phone or provider credentials are needed.").font(.caption).foregroundStyle(.secondary)
                }.padding(24)
            }.background(PinkTheme.background)
            .disabled(model.busy)
        }
    }
}

struct Dashboard: View {
    @EnvironmentObject var model: AppModel
    @State private var safety = false
    var body: some View {
        TabView {
            if model.isDriver {
                shell("Drive") { DriverScreen() }
                    .tabItem { Label("Drive", systemImage: "steeringwheel") }
                shell("Trips") { DriverTrips() }
                    .tabItem { Label("Trips", systemImage: "clock") }
                shell("Earnings") { DriverEarnings() }
                    .tabItem { Label("Earnings", systemImage: "banknote") }
                shell("Account") { DriverAccount() }
                    .tabItem { Label("Account", systemImage: "person.crop.circle") }
            } else {
                shell("Pink Wheel") { RiderScreen() }
                    .tabItem { Label("Ride", systemImage: "map") }
                shell("Pink Pool") { PoolScreen() }
                    .tabItem { Label("Pool", systemImage: "person.2") }
                shell("Activity") { ActivityScreen() }
                    .tabItem { Label("Activity", systemImage: "clock") }
                shell("Account") { AccountScreen() }
                    .tabItem { Label("Account", systemImage: "person.crop.circle") }
            }
        }
        .sheet(isPresented: $safety) { NavigationStack { SafetyScreen() } }
    }
    private func shell<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        NavigationStack {
            content()
                .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        if title == "Pink Wheel" && !model.isDriver {
                            Menu {
                                NavigationLink("Driver Mode") { DriverApplicationScreen() }
                                NavigationLink("My rides") { ActivityScreen() }
                                NavigationLink("Pink Pool") { PoolScreen() }
                                NavigationLink("My profile") { AccountScreen() }
                                Button("Safety") { safety = true }
                            } label: { Image(systemName: "line.3.horizontal").accessibilityLabel("Account menu") }
                        }
                        Text("FIXTURE").font(.caption2.weight(.bold)).foregroundStyle(.secondary)
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button { safety = true } label: {
                            Label("SOS", systemImage: "shield.lefthalf.filled")
                                .font(.subheadline.bold()).foregroundStyle(.red)
                        }.accessibilityLabel("Simulated SOS")
                    }
                }
        }
    }
}
