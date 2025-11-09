import { createConfigClient } from "./index.js";

describe("createConfigClient", () => {
  test("supports memory provider for fast unit tests", async () => {
    const client = await createConfigClient({
      userId: "jane@example.com",
      provider: {
        kind: "memory",
        document: {
          version: "test",
          features: [
            {
              name: "newDashboard",
              enabled: true,
              allowlist: ["jane@example.com"]
            }
          ]
        }
      }
    });

    expect(await client.isEnabled("newDashboard")).toBe(true);
  });
});
