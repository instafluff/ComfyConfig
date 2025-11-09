import { readFile } from "node:fs/promises";
import type { FeatureConfig } from "../types.js";
import type { ConfigProvider } from "./base.js";
import { normalizeConfig } from "./config.js";

export class FileConfigProvider implements ConfigProvider {
	constructor( private readonly path: string ) {}

	async load( _userId?: string ): Promise<FeatureConfig> {
		const raw = await readFile( this.path, "utf8" );
		const config = JSON.parse( raw ) as FeatureConfig;
		return normalizeConfig( config );
	}
}
