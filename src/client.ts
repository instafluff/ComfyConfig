import { evaluateFeature } from "./evaluator.js";
import { cloneConfig, normalizeConfig } from "./providers/config.js";
import type { ConfigProvider } from "./providers/base.js";
import type { FeatureConfig, FeatureFlag, DebugSnapshot } from "./types.js";
import { validateFeatureConfig } from "./validate.js";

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
	private snapshot: FeatureConfig = { features: [] };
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
		return this.snapshot.features.map( ( feature ) => ( {
			...feature,
			allowlist: feature.allowlist ? [ ...feature.allowlist ] : undefined,
		} ) );
	}

	async forceRefresh(): Promise<void> {
		await this.refresh();
	}

	async getConfig(): Promise<FeatureConfig> {
		await this.ensureFresh();
		return cloneConfig( this.snapshot );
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
		catch ( error ) {
			this.lastError = error instanceof Error ? error : new Error( "Unknown refresh error" );
			this.lastErrorAt = Date.now();
		}
	}

	private async refresh(): Promise<void> {
		const config = await this.provider.load( this.userId );

		if( !validateFeatureConfig( config ) ) {
			throw new Error( "Invalid feature config received from provider" );
		}

		const normalized = normalizeConfig( config );
		this.snapshot = normalized;
		this.lastLoaded = Date.now();
		this.lastError = undefined;
		this.lastErrorAt = undefined;
	}
}
