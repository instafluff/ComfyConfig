import { evaluateFeature } from "./evaluator.js";
import type { ConfigProvider } from "./providers/base.js";
import type { FeatureDocument, FeatureFlag, DebugSnapshot } from "./types.js";
import { validateFeatureDocument } from "./validate.js";

export type ConfigClientOptions = {
  userId?: string;
  provider: ConfigProvider;
  ttlMs?: number;
};

export class ConfigClient {
	private readonly userId?: string;
	private readonly provider: ConfigProvider;
	private readonly ttlMs: number;
	private lastLoaded = 0;
	private snapshot: FeatureDocument = { features: [] };
	private lastError?: Error;
	private lastErrorAt?: number;

	private constructor( options: ConfigClientOptions ) {
		this.userId = options.userId;
		this.provider = options.provider;
		this.ttlMs = options.ttlMs ?? 60_000;
	}

	static async create( options: ConfigClientOptions ): Promise<ConfigClient> {
		const client = new ConfigClient( options );
		await client.refresh();
		return client;
	}

	async isEnabled( name: string ): Promise<boolean> {
		await this.ensureFresh();
		const feature = this.snapshot.features.find( ( candidate ) => candidate.name === name );
		return evaluateFeature( feature, this.userId );
	}

	getAllFeatures(): FeatureFlag[] {
		return this.snapshot.features.map( ( feature ) => ( { ...feature } ) );
	}

	async forceRefresh(): Promise<void> {
		await this.refresh();
	}

	async getDocument(): Promise<FeatureDocument> {
		await this.ensureFresh();

	return {
		version: this.snapshot.version,
		features: this.snapshot.features.map( ( feature ) => ( {
			...feature,
			allowlist: feature.allowlist ? [ ...feature.allowlist ] : undefined,
		} ) ),
	};
	}

	debug(): DebugSnapshot {
		return {
			loadedAt: this.lastLoaded || null,
			ttlMs: this.ttlMs,
			featureCount: this.snapshot.features.length,
			version: this.snapshot.version,
			lastError: this.lastError ? this.lastError.message : undefined,
			lastErrorAt: this.lastErrorAt,
		};
	}

	private async ensureFresh(): Promise<void> {
		const now = Date.now();

		if( now - this.lastLoaded <= this.ttlMs ) {
			return;
		}

		try {
			await this.refresh();
		}
		catch( error ) {
			this.lastError = error instanceof Error ? error : new Error( "Unknown refresh error" );
			this.lastErrorAt = Date.now();
		}
	}

	private async refresh(): Promise<void> {
		const document = await this.provider.load();

		if( !validateFeatureDocument( document ) ) {
			throw new Error( "Invalid feature document received from provider" );
		}

		const cleaned: FeatureDocument = {
			version: document.version,
			features: document.features.map( ( feature ) => ( {
				...feature,
				allowlist: feature.allowlist ? Array.from( new Set( feature.allowlist ) ) : undefined,
			} ) ),
		};

		this.snapshot = cleaned;
		this.lastLoaded = Date.now();
		this.lastError = undefined;
		this.lastErrorAt = undefined;
	}
}
