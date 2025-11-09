import { ConfigClient, type ConfigClientOptions } from "./client.js";
import { evaluateFeature } from "./evaluator.js";
import { HttpConfigProvider } from "./providers/http.js";
import { MemoryConfigProvider } from "./providers/memory.js";
import type { FeatureDocument } from "./types.js";
import { validateFeatureDocument, validateFeatureFlag } from "./validate.js";

export type BrowserProviderOptions =
  | { kind: "http"; endpoint: string; authToken?: string }
  | { kind: "memory"; document: FeatureDocument };

export async function createConfigClient(options: {
  userId?: string;
  authToken?: string;
  provider: BrowserProviderOptions;
  ttlMs?: number;
}): Promise<ConfigClient> {
  const provider = createProvider(options.provider, options.authToken);

  const clientOptions: ConfigClientOptions = {
    userId: options.userId,
    ttlMs: options.ttlMs,
    provider
  };

  return ConfigClient.create(clientOptions);
}

export async function createTestConfigClient(
  document: FeatureDocument,
  options?: { userId?: string; ttlMs?: number }
): Promise<ConfigClient> {
  const provider = new MemoryConfigProvider(document);

  return ConfigClient.create({
    userId: options?.userId,
    ttlMs: options?.ttlMs,
    provider
  });
}

function createProvider(provider: BrowserProviderOptions, authToken?: string) {
  switch (provider.kind) {
    case "http":
      return new HttpConfigProvider(provider.endpoint, authToken ?? provider.authToken);
    case "memory":
      return new MemoryConfigProvider(provider.document);
  }
}

export { ConfigClient };
export { evaluateFeature };
export { HttpConfigProvider, MemoryConfigProvider };
export { validateFeatureDocument, validateFeatureFlag };
export type { FeatureDocument };
