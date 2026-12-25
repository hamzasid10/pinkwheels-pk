import XCTest
@testable import PinkWheelNative

private final class MemoryVault: SessionVault, @unchecked Sendable {
    private let lock = NSLock()
    private var value: DTO.Session?
    func read() throws -> DTO.Session? { lock.lock(); defer { lock.unlock() }; return value }
    func write(_ session: DTO.Session) throws { lock.lock(); defer { lock.unlock() }; value = session }
    func clear() throws { lock.lock(); defer { lock.unlock() }; value = nil }
}

private actor ScriptedTransport: HTTPTransport {
    let userID = "11111111-1111-4111-8111-111111111111"
    private var expires = false
    private var refreshes = 0
    private var calls = 0
    private var protectedCalls = 0
    func expire() { expires = true }
    func refreshCount() -> Int { refreshes }
    func callCount() -> Int { calls }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let url = try XCTUnwrap(request.url)
        XCTAssertEqual(url.host, "127.0.0.1")
        XCTAssertEqual(url.port, 8787)
        calls += 1
        let ref = UUID().uuidString
        func wrapped(_ data: [String: Any]) -> [String: Any] { ["data": data, "requestId": ref] }
        let session: [String: Any] = ["accessToken": "fixture.rider.only", "refreshToken": "fixture-refresh-rider", "expiresIn": 3600, "tokenType": "Bearer", "userId": userID]
        let object: [String: Any]
        let status: Int
        switch url.path {
        case "/api/v1/auth/login":
            XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
            object = wrapped(session); status = 200
        case "/api/v1/auth/refresh":
            refreshes += 1
            try await Task.sleep(for: .milliseconds(50))
            expires = false; object = wrapped(session); status = 200
        case "/api/v1/me":
            protectedCalls += 1
            XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer fixture.rider.only")
            if expires {
                object = ["error": ["code": "UNAUTHORIZED", "message": "Synthetic"], "requestId": ref]; status = 401
            } else {
                object = wrapped(["userId": userID, "roles": ["rider"], "profile": ["id": userID, "fullName": "Fixture rider", "phone": NSNull(), "city": NSNull(), "locationSharing": false]])
                status = 200
            }
        case "/api/v1/auth/logout":
            object = wrapped(["signedOut": true]); status = 200
        default:
            XCTFail("Unexpected path \(url.path)")
            object = ["error": ["code": "NOT_FOUND"], "requestId": ref]; status = 404
        }
        return (try JSONSerialization.data(withJSONObject: object),
                try XCTUnwrap(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])))
    }
}

final class APIClientTests: XCTestCase {
    func testNullableRequestFieldsAreExplicit() throws {
        let body = DTO.SOSRequest(alertId: UUID().uuidString, rideId: nil, location: nil, note: nil)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        XCTAssertTrue(object["rideId"] is NSNull)
        XCTAssertTrue(object["location"] is NSNull)
        XCTAssertTrue(object["note"] is NSNull)
        let decline = DTO.NegotiateRequest(rideId: UUID().uuidString, action: "decline", fare: nil)
        let encoded = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(decline)) as? [String: Any])
        XCTAssertTrue(encoded["fare"] is NSNull)
    }
    func testSessionRefreshIsSingleFlightAndSignoutClearsVault() async throws {
        let transport = ScriptedTransport()
        let vault = MemoryVault()
        let api = APIClient(transport: transport, vault: vault)
        let me = try await api.signIn(actor: "rider")
        XCTAssertEqual(me.roles, ["rider"])
        XCTAssertNotNil(try vault.read())
        await transport.expire()
        async let a = api.getMe()
        async let b = api.getMe()
        let (first, second) = try await (a, b)
        XCTAssertEqual(first, second)
        let count = await transport.refreshCount()
        XCTAssertEqual(count, 1)
        try await api.signOut()
        XCTAssertNil(try vault.read())
        let hasSession = await api.hasSession()
        XCTAssertFalse(hasSession)
    }
    func testForeignOrMalformedTargetsNeverReachTransport() async throws {
        let transport = ScriptedTransport()
        let api = APIClient(transport: transport, vault: MemoryVault())
        do {
            let _: DTO.Ride = try await api.getRide(id: "../../auth/login")
            XCTFail("malformed ID accepted")
        } catch let e as APIError { XCTAssertEqual(e.status, 400) }
        do {
            let _: DTO.Health = try await api.request("GET", "/../health", authenticated: false)
            XCTFail("unsafe path accepted")
        } catch let e as APIError { XCTAssertEqual(e.status, 400) }
        let calls = await transport.callCount()
        XCTAssertEqual(calls, 0)
        do { _ = try await api.signIn(actor: "real@example.com"); XCTFail("non-fixture account accepted") }
        catch let e as APIError { XCTAssertEqual(e.status, 400) }
    }
    func testPolylineAndFareValidation() {
        let points = PolylineDecoder.decode("_p~iF~ps|U_ulLnnqC_mqNvxq`@")
        XCTAssertEqual(points.count, 3)
        XCTAssertEqual(points.first?.lat ?? 0, 38.5, accuracy: 0.00001)
        XCTAssertEqual(PolylineDecoder.decode("!"), [])
        XCTAssertNil(wholeFare(3.5))
        XCTAssertNil(wholeFare(.infinity))
        XCTAssertEqual(wholeFare(700), 700)
        XCTAssertTrue(pinValid("0123")); XCTAssertFalse(pinValid("123")); XCTAssertFalse(pinValid("١٢٣٤"))
    }
    // Optional real loopback smoke on a Mac Simulator, never a remote host.
    func testOptionalLoopbackFixture() async throws {
        guard ProcessInfo.processInfo.environment["PW_RUN_LOOPBACK"] == "1" else {
            throw XCTSkip("Run the local mock and set PW_RUN_LOOPBACK=1 in the test environment")
        }
        let api = APIClient(vault: MemoryVault())
        let health = try await api.health()
        XCTAssertEqual(health.status, "ok")
        let me = try await api.signIn(actor: "rider")
        XCTAssertEqual(me.roles, ["rider"])
        let estimate = try await api.estimateFare(.init(pickup: FixtureConfiguration.pickup, dropoff: FixtureConfiguration.dropoff, vehicle: "car"))
        XCTAssertEqual(estimate.currency, "PKR")
        XCTAssertEqual(estimate.recommendedFare, 750)
        try await api.signOut()
    }
}
