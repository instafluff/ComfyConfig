import { ConfigClient, type ConfigClientOptions } from "./client.js";
import { MemoryConfigProvider, resolveProvider } from "./providers/index.js";
import type { ConfigProvider } from "./providers/base.js";
import type { FeatureConfig } from "./types.js";
import type { ProviderOptions } from "./providers/resolve.js";

export async function createConfigClient( options: {
	userId?: string;
	authToken?: string;
	provider: ProviderOptions;
	ttlMs?: number;
} ): Promise<ConfigClient> {
	const provider = withAuthToken( options.provider, options.authToken );

	const clientOptions: ConfigClientOptions = {
		userId: options.userId,
		provider,
		ttlMs: options.ttlMs,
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

function withAuthToken( provider: ProviderOptions, authToken?: string ): ConfigProvider {
	if( provider.kind === "http" && authToken ) {
		return resolveProvider( { ...provider, authToken } );
	}

	return resolveProvider( provider );
}

export { ConfigClient };
export type { ConfigClientOptions } from "./client.js";
export type {
	FeatureConfig,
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
export type { ProviderOptions } from "./providers/resolve.js";
export { validateFeatureConfig, validateFeatureFlag } from "./validate.js";
