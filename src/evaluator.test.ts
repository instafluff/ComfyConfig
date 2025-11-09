import { evaluateFeature } from "./evaluator.js";
import type { FeatureFlag } from "./types.js";

describe( "evaluateFeature", () => {
	const flag: FeatureFlag = {
		name: "beta",
		enabled: true,
	};

	test( "returns false when feature is missing", () => {
		expect( evaluateFeature( undefined, "user" ) ).toBe( false );
	} );

	test( "returns false when feature is disabled", () => {
		expect( evaluateFeature( { ...flag, enabled: false }, "user" ) ).toBe( false );
	} );

	test( "returns true when enabled without allowlist", () => {
		expect( evaluateFeature( flag, "user" ) ).toBe( true );
	} );

	test( "enforces allowlist when provided", () => {
		const allowlistedFlag: FeatureFlag = {
			...flag,
			allowlist: [ "allowed@example.com" ],
		};

		expect( evaluateFeature( allowlistedFlag, "allowed@example.com" ) ).toBe( true );
		expect( evaluateFeature( allowlistedFlag, "other@example.com" ) ).toBe( false );
		expect( evaluateFeature( allowlistedFlag ) ).toBe( false );
	} );
} );
