import Foundation
import Security

// Hard-coded fixture only. No production build configuration or configurable host.
enum FixtureConfiguration {
    static let baseURL = URL(string: "http://127.0.0.1:8787/api/v1")!
    static let password = "fixture-password-only"
    static let accounts = ["rider", "driver", "applicant", "stranger"]
    static let pickup = DTO.Point(lat: 31.52, lng: 74.35)
    static let dropoff = DTO.Point(lat: 31.54, lng: 74.38)
    static let date = "2030-01-01" // Fixture clock, not the device date.
    static func email(_ actor: String) -> String { actor + "@example.test" }
    static func allowedEmail(_ email: String) -> Bool {
        accounts.contains { Self.email($0) == email.lowercased() }
    }
}

struct APIError: LocalizedError, Sendable, Equatable {
    let status: Int
    let code: String
    let requestID: String?
    let retryAfter: Int?

    var errorDescription: String? {
        let message: String
        switch status {
        case 0: message = "The local fixture is unavailable. Start it on your Mac and try again."
        case 400, 422: message = "Check the entered values and try again."
        case 401: message = "Your fixture session has expired. Sign in again."
        case 403: message = "This action is not available for your account."
        case 404: message = "This item is no longer available. Refresh and try again."
        case 409: message = "The state or fare changed. Refresh and review before trying again."
        case 429: message = "Too many requests. Try again in \(retryAfter ?? 60) seconds."
        case 503: message = "This service is unavailable in the fixture."
        default: message = "Unable to complete this request. Please try again."
        }
        return message + (requestID.map { " Ref: " + $0 } ?? "")
    }
    static let session = APIError(status: 401, code: "SESSION_REQUIRED", requestID: nil, retryAfter: nil)
    static let local = APIError(status: 0, code: "FIXTURE_UNAVAILABLE", requestID: nil, retryAfter: nil)
    static let invalid = APIError(status: 400, code: "INVALID_INPUT", requestID: nil, retryAfter: nil)
}

struct APIEnvelope<T: Decodable>: Decodable { let data: T; let requestId: String }
private struct ErrorEnvelope: Decodable {
    struct Failure: Decodable { let code: String }
    let error: Failure
    let requestId: String
}

protocol SessionVault: Sendable {
    func read() throws -> DTO.Session?
    func write(_ session: DTO.Session) throws
    func clear() throws
}

/// Both tokens are stored in a single Keychain item (atomic update, device-only).
struct KeychainVault: SessionVault {
    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "com.pinkwheelpk.native.fixture.session",
         kSecAttrAccount as String: "local-fixture-v1"]
    }
    private func check(_ status: OSStatus) throws {
        guard status == errSecSuccess else { throw APIError.local }
    }
    func read() throws -> DTO.Session? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        try check(status)
        guard let data = result as? Data else { throw APIError.local }
        return try JSONDecoder().decode(DTO.Session.self, from: data)
    }
    func write(_ session: DTO.Session) throws {
        let data = try JSONEncoder().encode(session)
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var q = query
            q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            q[kSecValueData as String] = data
            try check(SecItemAdd(q as CFDictionary, nil))
        } else { try check(status) }
    }
    func clear() throws {
        let status = SecItemDelete(query as CFDictionary)
        if status != errSecItemNotFound { try check(status) }
    }
}

protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}
private final class NoRedirect: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
final class LoopbackTransport: HTTPTransport, @unchecked Sendable {
    private let session: URLSession
    init() {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForRequest = 12
        configuration.timeoutIntervalForResource = 20
        session = URLSession(configuration: configuration, delegate: NoRedirect(), delegateQueue: nil)
    }
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        guard let u = request.url, u.scheme == "http", u.host == "127.0.0.1",
              u.port == 8787, u.path.hasPrefix("/api/v1/"), u.query == nil,
              u.fragment == nil, u.user == nil, u.password == nil else { throw APIError.invalid }
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse, data.count <= 2_000_000 else {
                throw APIError.local
            }
            return (data, http)
        } catch is CancellationError { throw CancellationError() }
        catch { throw APIError.local }
    }
    deinit { session.invalidateAndCancel() }
}

actor APIClient {
    private let transport: any HTTPTransport
    private let vault: any SessionVault
    private var session: DTO.Session?
    // Epoch separates accounts; revision identifies the token refresh used for a request.
    private var epoch = 0
    private var revision = 0
    private var flight: (id: UUID, task: Task<DTO.Session, Error>)?

    init(transport: any HTTPTransport = LoopbackTransport(), vault: any SessionVault = KeychainVault()) {
        self.transport = transport
        self.vault = vault
    }

    func validateResourceID(_ id: String) throws {
        guard UUID(uuidString: id) != nil, id.count == 36 else { throw APIError.invalid }
    }
    private func validateSession(_ s: DTO.Session) throws {
        guard s.tokenType == "Bearer", s.expiresIn > 0, UUID(uuidString: s.userId) != nil,
              FixtureConfiguration.accounts.contains(where: {
                  s.accessToken == "fixture." + $0 + ".only" && s.refreshToken == "fixture-refresh-" + $0
              }) else { throw APIError.session }
    }
    func hasSession() -> Bool { session != nil }

    func restore() async throws -> DTO.Me? {
        guard let saved = try vault.read() else { return nil }
        do {
            try validateSession(saved)
            session = saved
            let me = try await getMe()
            guard me.userId == saved.userId else { throw APIError.session }
            return me
        } catch {
            try invalidate()
            throw error
        }
    }

    func signIn(actor: String, otp: Bool = false) async throws -> DTO.Me {
        guard FixtureConfiguration.accounts.contains(actor), session == nil else { throw APIError.invalid }
        let started = epoch
        let s: DTO.Session
        if otp {
            s = try await verifyOtp(.init(email: FixtureConfiguration.email(actor), purpose: "signin", code: "123456"))
        } else {
            s = try await login(.init(email: FixtureConfiguration.email(actor), password: FixtureConfiguration.password))
        }
        guard started == epoch, session == nil else { throw APIError.session }
        do {
            try validateSession(s)
            try vault.write(s)
            session = s
            revision += 1
            let me = try await getMe()
            guard me.userId == s.userId, started == epoch else { throw APIError.session }
            return me
        } catch {
            if started == epoch { try invalidate() }
            throw error
        }
    }

    // Clear local credentials first, including when the remote fixture has expired.
    func signOut() async throws {
        let token = session?.accessToken
        try invalidate()
        if let token {
            let _: DTO.Logout = try await raw("POST", "/auth/logout", token: token, bodyData: nil)
        }
    }
    private func invalidate() throws {
        epoch += 1
        revision += 1
        flight?.task.cancel()
        flight = nil
        session = nil
        try vault.clear()
    }

    private func refresh(ifRevision old: Int, epoch expected: Int) async throws -> DTO.Session {
        guard epoch == expected, let current = session else { throw APIError.session }
        if revision != old { return current }
        let pending: (id: UUID, task: Task<DTO.Session, Error>)
        if let flight { pending = flight }
        else {
            let task = Task { [self] in
                try await refreshSession(.init(refreshToken: current.refreshToken))
            }
            pending = (UUID(), task)
            flight = pending
        }
        do {
            let s = try await pending.task.value
            guard epoch == expected, session?.userId == current.userId else { throw APIError.session }
            if revision != old, let updated = session { return updated }
            try validateSession(s)
            guard s.userId == current.userId else { throw APIError.session }
            try vault.write(s)
            session = s
            revision += 1
            if flight?.id == pending.id { flight = nil }
            return s
        } catch {
            if epoch == expected, flight?.id == pending.id {
                // Never keep an uncertain refresh token after a failed rotation.
                try invalidate()
            }
            throw error
        }
    }

    func request<T: Decodable & Sendable>(_ method: String, _ path: String,
                  authenticated: Bool) async throws -> T {
        try await send(method, path, authenticated: authenticated, bodyData: nil)
    }
    func request<T: Decodable & Sendable, B: Encodable & Sendable>(_ method: String, _ path: String,
                  authenticated: Bool, body: B) async throws -> T {
        try await send(method, path, authenticated: authenticated, bodyData: JSONEncoder().encode(body))
    }

    private func send<T: Decodable & Sendable>(_ method: String, _ path: String,
                      authenticated: Bool, bodyData: Data?) async throws -> T {
        if !authenticated { return try await raw(method, path, token: nil, bodyData: bodyData) }
        guard let current = session else { throw APIError.session }
        let expected = epoch, old = revision
        do {
            let value: T = try await raw(method, path, token: current.accessToken, bodyData: bodyData)
            guard epoch == expected else { throw APIError.session }
            return value
        } catch let error as APIError where error.status == 401 {
            let updated = try await refresh(ifRevision: old, epoch: expected)
            do {
                let value: T = try await raw(method, path, token: updated.accessToken, bodyData: bodyData)
                guard epoch == expected else { throw APIError.session }
                return value
            } catch let repeated as APIError where repeated.status == 401 {
                if epoch == expected { try invalidate() }
                throw repeated
            }
        }
    }

    private func raw<T: Decodable & Sendable>(_ method: String, _ path: String, token: String?,
                     bodyData: Data?) async throws -> T {
        try Task.checkCancellation()
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        guard parts.first == "", parts.count > 1, parts.dropFirst().allSatisfy({
            !$0.isEmpty && $0.utf8.allSatisfy { ($0 >= 97 && $0 <= 122) || ($0 >= 65 && $0 <= 90) || ($0 >= 48 && $0 <= 57) || $0 == 45 }
        }), let url = URL(string: FixtureConfiguration.baseURL.absoluteString + path),
        (bodyData?.count ?? 0) <= 8192 else { throw APIError.invalid }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        if let bodyData {
            request.httpBody = bodyData
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        let (data, http) = try await transport.send(request)
        try Task.checkCancellation()
        guard (200..<300).contains(http.statusCode) else {
            let e = try? JSONDecoder().decode(ErrorEnvelope.self, from: data)
            let reference = e?.requestId.flatMapUUID
            let retry = http.value(forHTTPHeaderField: "Retry-After").flatMap(Int.init)
            throw APIError(status: http.statusCode,
                           code: e?.error.code ?? "HTTP_ERROR", requestID: reference,
                           retryAfter: retry.map { max(1, min($0, 86400)) })
        }
        do { return try JSONDecoder().decode(APIEnvelope<T>.self, from: data).data }
        catch { throw APIError(status: 502, code: "INVALID_CONTRACT", requestID: nil, retryAfter: nil) }
    }
}
private extension String {
    var flatMapUUID: String? { UUID(uuidString: self) != nil ? self : nil }
}
