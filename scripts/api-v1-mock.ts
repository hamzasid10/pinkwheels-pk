// Explicit development command; never imported by the production server.
import { startFixture } from "../tests/fixtures/api-v1-fixture.ts";
const fixture = await startFixture(8787);
console.log(
  "Pink Wheel isolated mock: " +
    fixture.baseUrl +
    "\nFake records only. Restart to reset. No production services are contacted.",
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    void fixture.close().then(() => process.exit(0));
  });
