import { evaluateFeature } from "../evaluator.js";
import type { FeatureConfig, FeatureFlag } from "../types.js";

export function normalizeConfig( config: FeatureConfig ): FeatureConfig {
	return {
		version: config.version,
		features: config.features.map( normalizeFeature ),
	};
}

export function filterConfigForUser( config: FeatureConfig, userId?: string ): FeatureConfig {
	if( !userId ) {
		return cloneConfig( config );
	}

	const features = config.features
		.filter( ( feature ) => evaluateFeature( feature, userId ) )
		.map( ( feature ) => ( {
			name: feature.name,
			enabled: feature.enabled,
			description: feature.description,
		} ) );

	return {
		version: config.version,
		features,
	};
}

export function cloneConfig( config: FeatureConfig ): FeatureConfig {
	return {
		version: config.version,
		features: config.features.map( cloneFeature ),
	};
}

function normalizeFeature( feature: FeatureFlag ): FeatureFlag {
	return {
		name: feature.name,
		enabled: Boolean( feature.enabled ),
		description: typeof feature.description === "string" ? feature.description : undefined,
		allowlist: feature.allowlist ? Array.from( new Set( feature.allowlist ) ) : undefined,
	};
}

function cloneFeature( feature: FeatureFlag ): FeatureFlag {
	return {
		name: feature.name,
		enabled: feature.enabled,
		description: feature.description,
		allowlist: feature.allowlist ? [ ...feature.allowlist ] : undefined,
	};
}
