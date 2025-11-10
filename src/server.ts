import express, {
	Router,
	type Express,
	type Request,
	type RequestHandler,
	type Response,
} from "express";
import type { Server } from "node:http";
import { ConfigClient } from "./client.js";
import type { ConfigProvider } from "./providers/base.js";
import { resolveProvider, type ProviderOptions, filterConfigForUser } from "./providers/index.js";
import type { FeatureConfig } from "./types.js";

type RequestShape = {
	method: string;
	url: string;
	headers: Record<string, string | undefined>;
	query: Record<string, string | undefined>;
	body?: unknown;
};

type BeforeSendHook = ( config: FeatureConfig, request: RequestShape ) => FeatureConfig | Promise<FeatureConfig>;

type ErrorHook = ( error: unknown, request: RequestShape ) => void;

type UserResolver = ( request: RequestShape ) => string | undefined;

export type ConfigServiceOptions = {
	provider: ProviderOptions | ConfigProvider;
	ttlMs?: number;
	route?: string;
	middlewares?: RequestHandler[];
	beforeSend?: BeforeSendHook;
	onError?: ErrorHook;
	authToken?: string;
 	resolveUserId?: UserResolver;
};

export async function createConfigRouter( options: ConfigServiceOptions ): Promise<Router> {
	const router = Router();
	const handler = await buildHandler( options );
	const middlewares = options.middlewares ?? [];

	router.get( "/", ...middlewares, handler );

	return router;
}

export async function createConfigServer( options: ConfigServiceOptions ): Promise<Express> {
	const app = express();
	const route = options.route ?? "/config";
	const router = await createConfigRouter( options );

	app.use( route, router );

	return app;
}

export async function startConfigServer( options: ConfigServiceOptions & { port?: number; host?: string } ): Promise<Server> {
	const app = await createConfigServer( options );
	const port = options.port ?? ( process.env.PORT ? Number( process.env.PORT ) : 3000 );
	const host = options.host ?? "0.0.0.0";

	return new Promise( ( resolve, reject ) => {
		const server = app.listen( port, host, () => resolve( server ) );
		server.once( "error", reject );
	} );
}

export type AzureFunctionContext = {
	log: ( ...entry: unknown[] ) => void;
	res?: {
		status?: number;
		headers?: Record<string, string>;
		body?: unknown;
	};
};

export type AzureFunctionRequest = {
	method: string;
	url: string;
	headers: Record<string, string | undefined>;
	query: Record<string, string | undefined>;
	body?: unknown;
};

export type AzureFunctionHandler = ( context: AzureFunctionContext, req: AzureFunctionRequest ) => Promise<void>;

export function createAzureFunctionHandler( options: ConfigServiceOptions ): AzureFunctionHandler {
	const resolvedProvider = resolveWithAuth( options.provider, options.authToken );
	const clientPromise = ConfigClient.create( {
		provider: resolvedProvider,
		ttlMs: options.ttlMs,
	} );
	const beforeSend = options.beforeSend ?? ( ( config ) => config );
	const onError = options.onError ?? ( () => {} );
 	const resolveUserId = options.resolveUserId ?? defaultUserResolver;

	return async ( context, req ) => {
		try {
			const client = await clientPromise;
			const requestShape = toRequestShape( req );
			const userId = resolveUserId( requestShape );

			if( userId === undefined ) {
				context.res = {
					status: 401,
					headers: {
						"content-type": "application/json; charset=utf-8",
					},
					body: { error: "Missing user identity" },
				};
				return;
			}
			const sourceConfig = await client.getConfig();
			const filtered = filterConfigForUser( sourceConfig, userId );
			const response = await beforeSend( filtered, requestShape );

			context.res = {
				status: 200,
				headers: {
					"content-type": "application/json; charset=utf-8",
				},
				body: response,
			};
		}
		catch ( error ) {
			const requestShape = toRequestShape( req );
			onError( error, requestShape );
			context.log?.( error instanceof Error ? error : new Error( String( error ) ) );
			context.res = {
				status: 500,
				headers: {
					"content-type": "application/json; charset=utf-8",
				},
				body: { error: "Failed to load feature configuration" },
			};
		}
	};
}

async function buildHandler( options: ConfigServiceOptions ): Promise<RequestHandler> {
	const resolvedProvider = resolveWithAuth( options.provider, options.authToken );
	const client = await ConfigClient.create( {
		provider: resolvedProvider,
		ttlMs: options.ttlMs,
	} );
	const beforeSend = options.beforeSend ?? ( ( config ) => config );
	const onError = options.onError ?? ( () => {} );
 	const resolveUserId = options.resolveUserId ?? defaultUserResolver;

	return async ( req: Request, res: Response ): Promise<void> => {
		try {
			const requestShape = toRequestShape( req );
			const userId = resolveUserId( requestShape );

			if( userId === undefined ) {
				res.status( 401 ).json( { error: "Missing user identity" } );
				return;
			}
			const sourceConfig = await client.getConfig();
			const filtered = filterConfigForUser( sourceConfig, userId );
			const response = await beforeSend( filtered, requestShape );
			res.json( response );
		}
		catch ( error ) {
			const requestShape = toRequestShape( req );
			onError( error, requestShape );
			res.status( 500 ).json( { error: "Failed to load feature configuration" } );
		}
	};
}

function resolveWithAuth( provider: ProviderOptions | ConfigProvider, authToken?: string ): ConfigProvider {
	if( isProvider( provider ) ) {
		return provider;
	}

	if( provider.kind === "http" && authToken && !provider.authToken ) {
		return resolveProvider( { ...provider, authToken } );
	}

	return resolveProvider( provider );
}

function isProvider( candidate: ProviderOptions | ConfigProvider ): candidate is ConfigProvider {
	return typeof candidate === "object" && candidate !== null && typeof ( candidate as ConfigProvider ).load === "function";
}

function toRequestShape( req: Request | AzureFunctionRequest ): RequestShape {
	return {
		method: req.method,
		url: req.url,
		headers: normaliseHeaders( req.headers ),
		query: normaliseQuery( req.query ),
		body: ( req as Request ).body ?? req.body,
	};
}

function normaliseHeaders( headers: Request["headers"] | AzureFunctionRequest["headers"] ): Record<string, string | undefined> {
	const result: Record<string, string | undefined> = {};

	for( const [ key, value ] of Object.entries( headers ?? {} ) ) {
		if( Array.isArray( value ) ) {
			result[ key.toLowerCase() ] = value.join( "," );
		}
		else if( typeof value === "string" ) {
			result[ key.toLowerCase() ] = value;
		}
		else if( typeof value === "number" ) {
			result[ key.toLowerCase() ] = String( value );
		}
		else if( value != null ) {
			result[ key.toLowerCase() ] = String( value );
		}
		else {
			result[ key.toLowerCase() ] = undefined;
		}
	}

	return result;
}

function normaliseQuery( query: Request["query"] | AzureFunctionRequest["query"] ): Record<string, string | undefined> {
	if( !query ) {
		return {};
	}

	const result: Record<string, string | undefined> = {};

	for( const [ key, value ] of Object.entries( query ) ) {
		if( Array.isArray( value ) ) {
			const first = value[ 0 ];
			result[ key ] = typeof first === "string" ? first : first != null ? String( first ) : undefined;
		}
		else if( typeof value === "object" && value !== null && "toString" in value ) {
			result[ key ] = String( value );
		}
		else if( value != null ) {
			result[ key ] = String( value );
		}
		else {
			result[ key ] = undefined;
		}
	}

	return result;
}

const defaultUserResolver: UserResolver = ( request ) => {
	return request.headers[ "x-user-id" ]
		?? request.headers[ "x-ms-client-principal-name" ]
		?? request.headers[ "x-client-principal-name" ]
		?? undefined;
};
