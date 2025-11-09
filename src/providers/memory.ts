import type { FeatureConfig } from "../types.js";
import type { ConfigProvider } from "./base.js";
import { normalizeConfig } from "./config.js";

export class MemoryConfigProvider implements ConfigProvider {
	constructor( private config: FeatureConfig ) {}

	async load( _userId?: string ): Promise<FeatureConfig> {
		return normalizeConfig( this.config );
	}

	update( config: FeatureConfig ) {
		this.config = config;
	}
}
