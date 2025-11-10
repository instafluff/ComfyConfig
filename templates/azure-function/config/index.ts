// @ts-nocheck
import { createAzureFunctionHandler } from "comfyconfig/server";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const handlerDir = typeof __dirname === "string"
	? __dirname
	: dirname( fileURLToPath( import.meta.url ) );
let handlerPromise: Promise<ReturnType<typeof createAzureFunctionHandler>> | null = null;

export async function run( context: any, req: any ) {
	try {
		const handler = await resolveHandler();
		await handler( context, toFunctionRequest( req ) );
		if( !context.res ) {
			context.res = { status: 204 };
		}
	}
	catch ( error ) {
		context.log?.( "Failed to process ComfyConfig request", error );
		context.res = {
			status: 500,
			headers: { "content-type": "application/json; charset=utf-8" },
			body: { error: "ComfyConfig handler failed to initialise. Check function logs for details." },
		};
	}
}

async function resolveHandler() {
	if( !handlerPromise ) {
		handlerPromise = ( async () => {
			const provider = resolveProviderOptions();
			return createAzureFunctionHandler( {
				provider,
				resolveUserId: ( request ) =>
					request.headers[ "x-ms-client-principal-name" ] ?? request.headers[ "x-user-id" ],
				beforeSend: ( config ) => config,
				onError: ( error, request ) => {
					console.error( "Failed to load feature configuration", error, request );
				},
			} );
		} )();
	}

	return handlerPromise;
}

function resolveProviderOptions() {
	const endpoint = process.env.APP_CONFIG_ENDPOINT;
	const forcedKind = process.env.COMFYCONFIG_PROVIDER;
	const providerKind = ( forcedKind ?? ( endpoint ? "azure" : "file" ) ).toLowerCase();

	switch( providerKind ) {
	case "azure":
		if( !endpoint ) {
			throw new Error( "Azure provider selected but APP_CONFIG_ENDPOINT is not set." );
		}
		return { kind: "azure", endpoint } as const;
	case "file":
		return {
			kind: "file",
			path: resolveConfigPath( process.env.COMFYCONFIG_CONFIG_PATH ?? "./config/features.json" ),
		} as const;
	default:
		throw new Error( `Unsupported provider kind: ${providerKind}` );
	}
}

function resolveConfigPath( rawPath: string ) {
	if( isAbsolute( rawPath ) ) {
		return rawPath;
	}

	return join( handlerDir, rawPath );
}

function toFunctionRequest( request: any ) {
	const headers: Record<string, string | undefined> = {};
	if( request.headers ) {
		for( const [ key, value ] of Object.entries( request.headers ) ) {
			headers[ String( key ).toLowerCase() ] = value === null || value === undefined ? undefined : String( value );
		}
	}

	const query: Record<string, string | undefined> = {};
	if( request.query ) {
		for( const [ key, value ] of Object.entries( request.query ) ) {
			query[ String( key ) ] = value === null || value === undefined ? undefined : String( value );
		}
	}

	return {
		method: request.method,
		url: request.url,
		headers,
		query,
		body: request.body,
	};
}
