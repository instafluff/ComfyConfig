// @ts-nocheck
import { app } from "@azure/functions";
import { createAzureFunctionHandler } from "comfyconfig/server";

const endpoint = process.env.APP_CONFIG_ENDPOINT;

if( !endpoint ) {
	throw new Error( "APP_CONFIG_ENDPOINT environment variable must be set." );
}

const handler = createAzureFunctionHandler( {
	provider: {
		kind: "azure",
		endpoint,
	},
	beforeSend: ( document, request ) => {
		// Apply any last-mile filtering here (e.g., per-tenant trimming).
		return document;
	},
	onError: ( error ) => {
		console.error( "Failed to load feature configuration", error );
	},
} );

app.http( "get-config", {
	authLevel: "anonymous",
	methods: [ "GET" ],
	handler,
} );
