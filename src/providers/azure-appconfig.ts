import { DefaultAzureCredential } from "@azure/identity";
import { AppConfigurationClient } from "@azure/app-configuration";
import type { FeatureConfig, FeatureFlag } from "../types.js";
import type { ConfigProvider } from "./base.js";
import { normalizeConfig } from "./config.js";

export class AzureAppConfigProvider implements ConfigProvider {
	private readonly client: AppConfigurationClient;

	constructor( endpoint: string ) {
		this.client = new AppConfigurationClient( endpoint, new DefaultAzureCredential() );
	}

	async load( _userId?: string ): Promise<FeatureConfig> {
		const features: FeatureFlag[] = [];

		const featureIterator = this.client.listConfigurationSettings( {
			keyFilter: ".appconfig.featureflag@*",
		} );

		for await ( const setting of featureIterator ) {
			if( !setting.value ) {
				continue;
			}

			try {
				const raw = JSON.parse( setting.value );
				features.push( {
					name: raw.id,
					enabled: Boolean( raw.enabled ),
					description: typeof raw.description === "string" ? raw.description : undefined,
				} );
			}
			catch {
				// ignore malformed entries, they will be surfaced via validation later if needed
			}
		}

		const allowlistIterator = this.client.listConfigurationSettings( {
			keyFilter: "Allowlist:*",
		} );

		const allowlistMap: Record<string, string[]> = {};

		for await ( const setting of allowlistIterator ) {
			if( !setting.value || !setting.key ) {
				continue;
			}

			try {
				const parsed = JSON.parse( setting.value );

				if( Array.isArray( parsed ) && parsed.every( ( entry ) => typeof entry === "string" ) ) {
					const featureName = setting.key.replace( /^Allowlist:/, "" );
					allowlistMap[ featureName ] = parsed;
				}
			}
			catch {
				// ignore malformed allowlist entries
			}
		}

		for( const feature of features ) {
			const allowlist = allowlistMap[ feature.name ];
			if( allowlist ) {
				feature.allowlist = allowlist;
			}
		}

		const config: FeatureConfig = { features };
		return normalizeConfig( config );
	}
}
