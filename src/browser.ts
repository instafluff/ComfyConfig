import { ConfigClient, type ConfigClientOptions } from "./client.js";
import { evaluateFeature } from "./evaluator.js";
import { HttpConfigProvider } from "./providers/http.js";
import { MemoryConfigProvider } from "./providers/memory.js";
import type { FeatureConfig } from "./types.js";
import { validateFeatureConfig, validateFeatureFlag } from "./validate.js";

export type BrowserProviderOptions =
	| { kind: "http"; endpoint: string; authToken?: string }
	| { kind: "memory"; config: FeatureConfig };

export async function createConfigClient( options: {
  userId?: string;
  authToken?: string;
  provider: BrowserProviderOptions;
  ttlMs?: number;
} ): Promise<ConfigClient> {
	const provider = createProvider( options.provider, options.authToken );

	const clientOptions: ConfigClientOptions = {
		userId: options.userId,
		ttlMs: options.ttlMs,
		provider,
	};

	return ConfigClient.create( clientOptions );
}

export async function createTestConfigClient(
	config: FeatureConfig,
	options?: { userId?: string; ttlMs?: number },
): Promise<ConfigClient> {
	const provider = new MemoryConfigProvider( config );

	return ConfigClient.create( {
		userId: options?.userId,
		ttlMs: options?.ttlMs,
		provider,
	} );
}

function createProvider( provider: BrowserProviderOptions, authToken?: string ) {
	switch( provider.kind ) {
	case "http":
		return new HttpConfigProvider( provider.endpoint, authToken ?? provider.authToken );
	case "memory":
		return new MemoryConfigProvider( provider.config );
	}
}

export { ConfigClient };
export { evaluateFeature };
export { HttpConfigProvider, MemoryConfigProvider };
export { validateFeatureConfig, validateFeatureFlag };
export type { FeatureConfig };
