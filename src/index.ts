import { ConfigClient, type ConfigClientOptions } from "./client.js";
import {
	AzureAppConfigProvider,
	FileConfigProvider,
	HttpConfigProvider,
	MemoryConfigProvider,
} from "./providers/index.js";
import type { ConfigProvider } from "./providers/base.js";
import type { FeatureDocument } from "./types.js";

export type ProviderOptions =
	| { kind: "azure"; endpoint: string }
	| { kind: "http"; endpoint: string }
	| { kind: "file"; path: string }
	| { kind: "memory"; document: FeatureDocument };

export async function createConfigClient( options: {
	userId?: string;
	authToken?: string;
	provider: ProviderOptions;
	ttlMs?: number;
} ): Promise<ConfigClient> {
	const provider = createProvider( options.provider, options.authToken );

	const clientOptions: ConfigClientOptions = {
		userId: options.userId,
		provider,
		ttlMs: options.ttlMs,
	};

	return ConfigClient.create( clientOptions );
}

export async function createTestConfigClient(
	document: FeatureDocument,
	options?: { userId?: string; ttlMs?: number },
): Promise<ConfigClient> {
	const provider = new MemoryConfigProvider( document );

	return ConfigClient.create( {
		userId: options?.userId,
		ttlMs: options?.ttlMs,
		provider,
	} );
}

function createProvider( provider: ProviderOptions, authToken?: string ): ConfigProvider {
	switch( provider.kind ) {
	case "azure":
		return new AzureAppConfigProvider( provider.endpoint );
	case "http":
		return new HttpConfigProvider( provider.endpoint, authToken );
	case "file":
		return new FileConfigProvider( provider.path );
	case "memory":
		return new MemoryConfigProvider( provider.document );
	}
}

export { ConfigClient };
export type { ConfigClientOptions } from "./client.js";
export type {
	FeatureDocument,
	FeatureFlag,
	DebugSnapshot,
} from "./types.js";
export { evaluateFeature } from "./evaluator.js";
export {
	AzureAppConfigProvider,
	FileConfigProvider,
	HttpConfigProvider,
	MemoryConfigProvider,
} from "./providers/index.js";
export { validateFeatureDocument, validateFeatureFlag } from "./validate.js";
