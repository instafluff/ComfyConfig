import request from "supertest";
import type { FeatureDocument } from "./types.js";
import { createConfigServer, createAzureFunctionHandler } from "./server.js";

describe( "server helpers", () => {
	test( "serves the current feature document over HTTP", async () => {
		const document: FeatureDocument = {
			version: "v-http",
			features: [
				{ name: "welcome", enabled: true },
			],
		};

		const app = await createConfigServer( {
			provider: { kind: "memory", document },
		} );

		const response = await request( app ).get( "/config" );

		expect( response.status ).toBe( 200 );
		expect( response.body ).toEqual( document );
	} );

	test( "runs beforeSend to customise the payload", async () => {
		const document: FeatureDocument = {
			version: "v-mask",
			features: [
				{ name: "secret", enabled: true },
			],
		};

		const app = await createConfigServer( {
			provider: { kind: "memory", document },
			beforeSend: ( value ) => ( {
				...value,
				features: value.features.map( ( feature ) => ( { ...feature, enabled: false } ) ),
			} ),
		} );

		const response = await request( app ).get( "/config" );

		expect( response.status ).toBe( 200 );
		expect( response.body.features[ 0 ].enabled ).toBe( false );
	} );

	test( "provides an Azure Function-compatible handler", async () => {
		const document: FeatureDocument = {
			version: "v-azure",
			features: [
				{ name: "welcome", enabled: true },
			],
		};

		const handler = createAzureFunctionHandler( {
			provider: { kind: "memory", document },
		} );

		const context: { log: jest.Mock; res?: { status?: number; body?: unknown } } = {
			log: jest.fn(),
		};

		await handler( context, {
			method: "GET",
			url: "/api/config",
			headers: {},
			query: {},
		} );

		expect( context.res?.status ).toBe( 200 );
		expect( context.res?.body ).toEqual( document );
	} );
} );
