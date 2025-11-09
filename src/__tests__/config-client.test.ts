import { ConfigClient } from "../client.js";
import type { ConfigProvider } from "../providers/base.js";
import type { FeatureDocument } from "../types.js";
import { createTestConfigClient } from "../index.js";

describe("ConfigClient debugging", () => {
  test("debug snapshot reports last load metadata", async () => {
    const document: FeatureDocument = {
      version: "v-test",
      features: [
        {
          name: "newDashboard",
          enabled: true,
          description: "Opt-in UI"
        }
      ]
    };

    const client = await createTestConfigClient(document, {
      userId: "jane@example.com",
      ttlMs: 1_000
    });

    expect(await client.isEnabled("newDashboard")).toBe(true);

    const snapshot = client.debug();

    expect(snapshot.loadedAt).not.toBeNull();
    expect(snapshot.ttlMs).toBe(1_000);
    expect(snapshot.featureCount).toBe(1);
    expect(snapshot.version).toBe("v-test");
    expect(snapshot.lastError).toBeUndefined();
  });

  test("stale-on-error preserves last good snapshot and reports failure", async () => {
    const initialDocument: FeatureDocument = {
      version: "v1",
      features: [
        {
          name: "supportChat",
          enabled: true
        }
      ]
    };

    const provider = new FlakyProvider(initialDocument);

    const client = await ConfigClient.create({
      provider,
      ttlMs: 10,
      userId: "vip@example.com"
    });

    expect(await client.isEnabled("supportChat")).toBe(true);

    const disabledDocument: FeatureDocument = {
      version: "v2",
      features: [
        {
          name: "supportChat",
          enabled: false
        }
      ]
    };

    provider.setDocument(disabledDocument);
    provider.fail("service outage");

    await wait(20);

    const resultDuringOutage = await client.isEnabled("supportChat");
    expect(resultDuringOutage).toBe(true);

    const snapshotAfterFailure = client.debug();
    expect(snapshotAfterFailure.lastError).toBe("service outage");
    expect(snapshotAfterFailure.featureCount).toBe(1);
    expect(snapshotAfterFailure.version).toBe("v1");

    provider.clearFailure();

    await client.forceRefresh();

    const snapshotAfterRecovery = client.debug();
    expect(snapshotAfterRecovery.lastError).toBeUndefined();
    expect(snapshotAfterRecovery.version).toBe("v2");

    const resultAfterRecovery = await client.isEnabled("supportChat");
    expect(resultAfterRecovery).toBe(false);
  });
});

class FlakyProvider implements ConfigProvider {
  private document: FeatureDocument;
  private failureMessage?: string;

  constructor(initialDocument: FeatureDocument) {
    this.document = initialDocument;
  }

  setDocument(nextDocument: FeatureDocument) {
    this.document = nextDocument;
  }

  fail(message: string) {
    this.failureMessage = message;
  }

  clearFailure() {
    this.failureMessage = undefined;
  }

  async load(): Promise<FeatureDocument> {
    if (this.failureMessage) {
      throw new Error(this.failureMessage);
    }

    return this.document;
  }
}

function wait(durationMs: number) {
  return new Promise((resolve) => setTimeout(resolve, durationMs));
}
