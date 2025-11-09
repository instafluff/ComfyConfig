import { ConfigClient } from "./client.js";
import type { ConfigProvider } from "./providers/base.js";
import type { FeatureDocument } from "./types.js";
import { createTestConfigClient } from "./index.js";

describe( "ConfigClient", () => {
	test( "debug() exposes snapshot metadata without sensitive data", async () => {
		const document: FeatureDocument = {
			version: "v-test",
			features: [
				{
					name: "newDashboard",
					enabled: true,
					description: "Opt-in UI",
				},
			],
		};

		const client = await createTestConfigClient( document, {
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
		const initialDocument: FeatureDocument = {
			version: "v1",
			features: [
				{
					name: "supportChat",
					enabled: true,
				},
			],
		};

		const provider = new FlakyProvider( initialDocument );

		const client = await ConfigClient.create( {
			provider,
			ttlMs: 10,
			userId: "vip@example.com",
		} );

		expect( await client.isEnabled( "supportChat" ) ).toBe( true );

		const disabledDocument: FeatureDocument = {
			version: "v2",
			features: [
				{
					name: "supportChat",
					enabled: false,
				},
			],
		};

		provider.setDocument( disabledDocument );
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

	test( "getDocument() returns a fresh copy of the latest snapshot", async () => {
		const document: FeatureDocument = {
			version: "v-copy",
			features: [
				{ name: "beta", enabled: true, allowlist: [ "a@example.com" ] },
			],
		};

		const client = await createTestConfigClient( document );
		const result = await client.getDocument();

		expect( result ).toEqual( document );
		expect( result.features[ 0 ] ).not.toBe( document.features[ 0 ] );
		expect( result.features[ 0 ].allowlist ).not.toBe( document.features[ 0 ].allowlist );
	} );
} );

class FlakyProvider implements ConfigProvider {
	private document: FeatureDocument;
	private failureMessage?: string;

	constructor( initialDocument: FeatureDocument ) {
		this.document = initialDocument;
	}

	setDocument( nextDocument: FeatureDocument ) {
		this.document = nextDocument;
	}

	fail( message: string ) {
		this.failureMessage = message;
	}

	clearFailure() {
		this.failureMessage = undefined;
	}

	async load(): Promise<FeatureDocument> {
		if( this.failureMessage ) {
			throw new Error( this.failureMessage );
		}

		return this.document;
	}
}

function wait( durationMs: number ) {
	return new Promise( ( resolve ) => setTimeout( resolve, durationMs ) );
}
