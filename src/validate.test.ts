import { validateFeatureConfig, validateFeatureFlag } from "./validate.js";

describe( "validateFeatureFlag", () => {
	test( "accepts minimal valid flag", () => {
		expect( validateFeatureFlag( { name: "flag", enabled: true } ) ).toBe( true );
	} );

	test( "rejects invalid allowlist entries", () => {
		expect(
			validateFeatureFlag( { name: "flag", enabled: true, allowlist: [ "ok", 42 as unknown as string ] } ),
		).toBe( false );
	} );
} );

describe( "validateFeatureConfig", () => {
	test( "rejects non-array features", () => {
		expect( validateFeatureConfig( { features: "nope" } ) ).toBe( false );
	} );

	test( "rejects config with invalid flag", () => {
		expect( validateFeatureConfig( { features: [ { name: 123, enabled: true } ] } ) ).toBe( false );
	} );

	test( "accepts valid config", () => {
		expect(
			validateFeatureConfig( {
				version: "v1",
				features: [
					{ name: "flag", enabled: false },
				],
			} ),
		).toBe( true );
	} );
} );
