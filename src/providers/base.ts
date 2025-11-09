import type { FeatureConfig } from "../types.js";

export interface ConfigProvider {
	load( userId?: string ): Promise<FeatureConfig>;
}
