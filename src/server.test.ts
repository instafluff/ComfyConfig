import request from "supertest";
import type { FeatureConfig } from "./types.js";
import { createConfigServer, createAzureFunctionHandler } from "./server.js";

describe( "server helpers", () => {
	test( "serves a user-filtered feature config over HTTP", async () => {
		const config: FeatureConfig = {
			version: "v-http",
			features: [
				{ name: "public", enabled: true },
				{ name: "vipOnly", enabled: true, allowlist: [ "vip@example.com" ] },
				{ name: "disabled", enabled: false },
			],
		};

		const app = await createConfigServer( {
			provider: { kind: "memory", config },
		} );

		const response = await request( app )
			.get( "/config" )
			.set( "x-user-id", "vip@example.com" );

		expect( response.status ).toBe( 200 );
		expect( response.body ).toEqual( {
			version: "v-http",
			features: [
				{ name: "public", enabled: true },
				{ name: "vipOnly", enabled: true },
			],
		} );

		const unauthenticated = await request( app ).get( "/config" );
		expect( unauthenticated.status ).toBe( 401 );
	} );

	test( "runs beforeSend to customise the payload", async () => {
		const config: FeatureConfig = {
			version: "v-mask",
			features: [
				{ name: "secret", enabled: true, allowlist: [ "vip@example.com" ] },
			],
		};

		const app = await createConfigServer( {
			provider: { kind: "memory", config },
			beforeSend: ( value ) => ( {
				...value,
				features: value.features.map( ( feature ) => ( { ...feature, enabled: false } ) ),
			} ),
		} );

		const response = await request( app )
			.get( "/config" )
			.set( "x-user-id", "vip@example.com" );

		expect( response.status ).toBe( 200 );
		expect( response.body.features[ 0 ].enabled ).toBe( false );
	} );

	test( "provides an Azure Function-compatible handler", async () => {
		const config: FeatureConfig = {
			version: "v-azure",
			features: [
				{ name: "welcome", enabled: true },
				{ name: "vipOnly", enabled: true, allowlist: [ "vip@example.com" ] },
			],
		};

		const handler = createAzureFunctionHandler( {
			provider: { kind: "memory", config },
		} );

		const context: { log: jest.Mock; res?: { status?: number; body?: unknown } } = {
			log: jest.fn(),
		};

		await handler( context, {
			method: "GET",
			url: "/api/config",
			headers: { "x-user-id": "vip@example.com" },
			query: {},
		} );

		expect( context.res?.status ).toBe( 200 );
		expect( context.res?.body ).toEqual( {
			version: "v-azure",
			features: [
				{ name: "welcome", enabled: true },
				{ name: "vipOnly", enabled: true },
			],
		} );
	} );
} );
