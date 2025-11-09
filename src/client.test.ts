import { ConfigClient } from "./client.js";
import type { ConfigProvider } from "./providers/base.js";
import type { FeatureConfig } from "./types.js";
import { createTestConfigClient } from "./index.js";

describe( "ConfigClient", () => {
	test( "debug() exposes snapshot metadata without sensitive data", async () => {
		const config: FeatureConfig = {
			version: "v-test",
			features: [
				{
					name: "newDashboard",
					enabled: true,
					description: "Opt-in UI",
				},
			],
		};

		const client = await createTestConfigClient( config, {
			userId: "jane@example.com",
			ttlMs: 1_000,
		} );

		expect( await client.isEnabled( "newDashboard" ) ).toBe( true );

		const snapshot = client.debug();

		expect( snapshot.loadedAt ).not.toBeNull();
		expect( snapshot.ttlMs ).toBe( 1_000 );
		expect( snapshot.featureCount ).toBe( 1 );
		expect( snapshot.version ).toBe( "v-test" );
		expect( snapshot.lastError ).toBeUndefined();
		expect( snapshot ).not.toHaveProperty( "provider" );
	} );

	test( "stale-on-error holds previous snapshot until refresh succeeds", async () => {
		const initialConfig: FeatureConfig = {
			version: "v1",
			features: [
				{
					name: "supportChat",
					enabled: true,
				},
			],
		};

		const provider = new FlakyProvider( initialConfig );

		const client = await ConfigClient.create( {
			provider,
			ttlMs: 10,
			userId: "vip@example.com",
		} );

		expect( await client.isEnabled( "supportChat" ) ).toBe( true );

		const disabledConfig: FeatureConfig = {
			version: "v2",
			features: [
				{
					name: "supportChat",
					enabled: false,
				},
			],
		};

		provider.setConfig( disabledConfig );
		provider.fail( "service outage" );

		await wait( 20 );

		expect( await client.isEnabled( "supportChat" ) ).toBe( true );

		const snapshotAfterFailure = client.debug();
		expect( snapshotAfterFailure.lastError ).toBe( "service outage" );
		expect( snapshotAfterFailure.featureCount ).toBe( 1 );
		expect( snapshotAfterFailure.version ).toBe( "v1" );

		provider.clearFailure();
		await client.forceRefresh();

		const snapshotAfterRecovery = client.debug();
		expect( snapshotAfterRecovery.lastError ).toBeUndefined();
		expect( snapshotAfterRecovery.version ).toBe( "v2" );
		expect( await client.isEnabled( "supportChat" ) ).toBe( false );
	} );

	test( "getConfig() returns a fresh copy of the latest snapshot", async () => {
		const config: FeatureConfig = {
			version: "v-copy",
			features: [
				{ name: "beta", enabled: true, allowlist: [ "a@example.com" ] },
			],
		};

		const client = await createTestConfigClient( config );
		const result = await client.getConfig();

		expect( result ).toEqual( config );
		expect( result.features[ 0 ] ).not.toBe( config.features[ 0 ] );
		expect( result.features[ 0 ].allowlist ).not.toBe( config.features[ 0 ].allowlist );
	} );

	test( "passes the user id to the provider during refresh", async () => {
		const config: FeatureConfig = {
			version: "v-tracking",
			features: [
				{ name: "public", enabled: true },
			],
		};

		const provider = new TrackingProvider( config );

		await ConfigClient.create( {
			provider,
			userId: "user-123",
		} );

		expect( provider.lastUserId ).toBe( "user-123" );
	} );
} );

class FlakyProvider implements ConfigProvider {
	private config: FeatureConfig;
	private failureMessage?: string;

	constructor( initialConfig: FeatureConfig ) {
		this.config = initialConfig;
	}

	setConfig( nextConfig: FeatureConfig ) {
		this.config = nextConfig;
	}

	fail( message: string ) {
		this.failureMessage = message;
	}

	clearFailure() {
		this.failureMessage = undefined;
	}

	async load( _userId?: string ): Promise<FeatureConfig> {
		if( this.failureMessage ) {
			throw new Error( this.failureMessage );
		}

		return this.config;
	}
}

class TrackingProvider implements ConfigProvider {
	public lastUserId?: string;

	constructor( private readonly config: FeatureConfig ) {}

	async load( userId?: string ): Promise<FeatureConfig> {
		this.lastUserId = userId;
		return this.config;
	}
}

function wait( durationMs: number ) {
	return new Promise( ( resolve ) => setTimeout( resolve, durationMs ) );
}
