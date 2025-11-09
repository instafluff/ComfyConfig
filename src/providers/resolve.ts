import { AzureAppConfigProvider } from "./azure-appconfig.js";
import { FileConfigProvider } from "./file.js";
import { HttpConfigProvider } from "./http.js";
import { MemoryConfigProvider } from "./memory.js";
import type { ConfigProvider } from "./base.js";
import type { FeatureDocument } from "../types.js";

export type ProviderOptions =
	| { kind: "azure"; endpoint: string }
	| { kind: "http"; endpoint: string; authToken?: string }
	| { kind: "file"; path: string }
	| { kind: "memory"; document: FeatureDocument };

export function resolveProvider( provider: ProviderOptions | ConfigProvider ): ConfigProvider {
	if( isProvider( provider ) ) {
		return provider;
	}

	switch( provider.kind ) {
	case "azure":
		return new AzureAppConfigProvider( provider.endpoint );
	case "http":
		return new HttpConfigProvider( provider.endpoint, provider.authToken );
	case "file":
		return new FileConfigProvider( provider.path );
	case "memory":
		return new MemoryConfigProvider( provider.document );
	default:
		throw new Error( "Unsupported provider kind" );
	}
}

function isProvider( candidate: ProviderOptions | ConfigProvider ): candidate is ConfigProvider {
	return typeof candidate === "object" && candidate !== null && typeof ( candidate as ConfigProvider ).load === "function";
}
