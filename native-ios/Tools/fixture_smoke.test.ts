import assert from "node:assert/strict";
import { test } from "node:test";
import { startFixture, pickup, dropoff, ids } from "../../tests/fixtures/api-v1-fixture.ts";

test("native sample search, arbitrary booking IDs, negotiation, pool, and SOS", async () => {
  const f = await startFixture();
  const calls = async (path: string, method = "GET", token?: string, body?: unknown) => {
    const r = await fetch(f.baseUrl + path, {
      method,
      redirect: "error",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await r.json();
    assert.ok(r.ok, path + ": " + r.status + " " + JSON.stringify(payload.error));
    assert.ok(payload.requestId);
    return payload.data;
  };
  try {
    const rider = (
      await calls("/auth/login", "POST", undefined, {
        email: "rider@example.test",
        password: "fixture-password-only",
      })
    ).accessToken;
    const driver = (
      await calls("/auth/login", "POST", undefined, {
        email: "driver@example.test",
        password: "fixture-password-only",
      })
    ).accessToken;
    const sessionToken = crypto.randomUUID();
    const suggestions = await calls("/maps/autocomplete", "POST", rider, {
      input: "Fixture",
      sessionToken,
      near: pickup,
    });
    assert.equal(suggestions.suggestions.length, 2);
    const start = await calls("/maps/place-details", "POST", rider, {
      placeId: suggestions.suggestions[0].placeId,
      sessionToken,
    });
    const end = await calls("/maps/place-details", "POST", rider, {
      placeId: suggestions.suggestions[1].placeId,
      sessionToken,
    });
    assert.deepEqual({ lat: start.lat, lng: start.lng }, pickup);
    assert.deepEqual({ lat: end.lat, lng: end.lng }, dropoff);
    const parameters = { pickup, dropoff, vehicle: "car" };
    const fare = await calls("/fares/estimate", "POST", rider, parameters);
    const book = (id: string) => ({
      rideId: id,
      ...parameters,
      expectedRecommendedFare: fare.recommendedFare,
      proposedFare: 700,
    });
    const seen = new Set<string>();
    for (let i = 0; i < 2; i++) {
      const id = crypto.randomUUID();
      const ride = await calls("/rides", "POST", rider, book(id));
      assert.equal(ride.id, id);
      assert.equal((await calls("/rides", "POST", rider, book(id))).id, id);
      const offer = (await calls("/drivers/offers", "GET", driver)).offers.find(
        (o: { rideId: string }) => o.rideId === id,
      );
      assert.ok(offer);
      assert.ok(!seen.has(offer.id));
      seen.add(offer.id);
      if (i === 0) {
        assert.equal((await calls("/rides/" + id + "/cancel", "POST", rider)).status, "cancelled");
        continue;
      }
      await calls("/offers/" + offer.id + "/negotiate", "POST", driver, {
        rideId: id,
        action: "driver_quote",
        fare: 750,
      });
      await calls("/offers/" + offer.id + "/negotiate", "POST", rider, {
        rideId: id,
        action: "rider_counter",
        fare: 700,
      });
      await calls("/offers/" + offer.id + "/negotiate", "POST", driver, {
        rideId: id,
        action: "driver_accept_counter",
        fare: 700,
      });
      await calls("/drivers/location", "POST", driver, { ...pickup, heading: 90 });
      const tracked = await calls("/rides/" + id + "/tracking", "GET", rider);
      assert.deepEqual({ lat: tracked.location.lat, lng: tracked.location.lng }, pickup);
      const pin = (await calls("/rides/" + id + "/pin", "GET", rider)).pin;
      await calls("/rides/" + id + "/status", "POST", driver, { action: "arriving" });
      await calls("/rides/" + id + "/status", "POST", driver, { action: "arrived" });
      await calls("/rides/" + id + "/start", "POST", driver, { pin });
      assert.equal(
        (await calls("/rides/" + id + "/status", "POST", driver, { action: "complete" })).status,
        "completed",
      );
      await calls("/rides/" + id + "/rating", "POST", rider, { stars: 5, comment: null });
      assert.equal((await calls("/drivers/earnings", "GET", driver)).totalEarnings, 700);
    }
    const routeId = crypto.randomUUID();
    const seatId = crypto.randomUUID();
    const alertId = crypto.randomUUID();
    await calls("/pool/routes", "POST", driver, {
      routeId,
      vehicleId: ids.vehicle,
      pickup,
      dropoff,
      departureDate: "2030-01-01",
      departureTime: "13:00",
      flexibleMinutes: 10,
      totalSeats: 3,
      pricePerSeat: 300,
      maxRouteDeviationKm: 2,
      notes: null,
    });
    const matches = await calls("/pool/search", "POST", rider, {
      pickup,
      dropoff,
      departureDate: "2030-01-01",
      seats: 1,
    });
    assert.ok(matches.matches.some((m: { route: { id: string } }) => m.route.id === routeId));
    await calls("/pool/routes/" + routeId + "/seats", "POST", rider, {
      seatId,
      pickup,
      dropoff,
      seats: 1,
      emergencyPhone: "+923000000000",
      expectedFare: 300,
    });
    await calls("/pool/seats/" + seatId + "/respond", "POST", driver, { action: "accept" });
    const poolPin = (await calls("/pool/seats/" + seatId + "/pin", "GET", rider)).pin;
    await calls("/pool/routes/" + routeId + "/status", "POST", driver, {
      action: "start",
      pins: [{ seatId, pin: poolPin }],
    });
    await calls("/pool/routes/" + routeId + "/status", "POST", driver, {
      action: "complete",
      pins: [],
    });
    await calls("/pool/seats/" + seatId + "/rating", "POST", rider, { stars: 5, comment: null });
    assert.equal((await calls("/drivers/earnings", "GET", driver)).totalEarnings, 1000);
    const alert = { alertId, rideId: null, location: pickup, note: "Fixture simulation" };
    assert.equal((await calls("/sos", "POST", rider, alert)).saved, true);
    assert.equal((await calls("/sos", "POST", rider, alert)).whatsapp, "not_retried");
    assert.deepEqual(f.sends, [{ saved: true }]);
    await calls("/auth/logout", "POST", rider);
    await calls("/auth/logout", "POST", driver);
    assert.equal(f.table["ride_offers"]!.filter((r) => seen.has(String(r["id"]))).length, 2);
  } finally {
    await f.close();
  }
});
