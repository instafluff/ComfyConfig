import type { FeatureConfig } from "../types.js";
import type { ConfigProvider } from "./base.js";
import { normalizeConfig } from "./config.js";

export class HttpConfigProvider implements ConfigProvider {
	constructor( private readonly endpoint: string, private readonly authToken?: string ) {}

	async load( userId?: string ): Promise<FeatureConfig> {
		const headers: Record<string, string> = {};

		if( this.authToken ) {
			headers.Authorization = `Bearer ${this.authToken}`;
		}

		if( userId ) {
			headers[ "x-user-id" ] = userId;
		}

		const response = await fetch( this.endpoint, {
			headers: Object.keys( headers ).length > 0 ? headers : undefined,
		} );

		if( !response.ok ) {
			throw new Error( `Failed to load feature config: ${response.status}` );
		}

		const config = ( await response.json() ) as FeatureConfig;
		return normalizeConfig( config );
	}
}
