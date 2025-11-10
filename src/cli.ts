import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { startConfigServer, type ConfigServiceOptions } from "./server.js";
import type { ConfigProvider } from "./providers/base.js";
import { resolveProvider, type ProviderOptions } from "./providers/index.js";

type Flag =
	| "provider"
	| "endpoint"
	| "file"
	| "token"
	| "ttl"
	| "route"
	| "port"
	| "host"
	| "config"
	| "userHeader"
	| "help"
	| "version";

type ParsedArgs = {
	values: Partial<Record<Exclude<Flag, "help" | "version">, string>>;
	helpRequested: boolean;
	versionRequested: boolean;
};

type HookExports = {
	beforeSend?: ConfigServiceOptions["beforeSend"];
	onError?: ConfigServiceOptions["onError"];
	middlewares?: ConfigServiceOptions["middlewares"];
	resolveUserId?: ConfigServiceOptions["resolveUserId"];
};

type Command = "serve" | "deploy";

type CommandContext = {
	command: Command;
	args: string[];
};

async function main(): Promise<void> {
	try {
		const context = extractCommand( process.argv.slice( 2 ) );

		if( context.command === "serve" ) {
			await runServe( context.args );
		}
		else {
			await runDeploy( context.args );
		}
	}
	catch ( error ) {
		const message = error instanceof Error ? error.message : String( error );
		process.stderr.write( `ComfyConfig CLI error: ${message}\n` );
		process.exitCode = 1;
	}
}

function extractCommand( argv: string[] ): CommandContext {
	const first = argv[ 0 ];

	if( !first || first.startsWith( "-" ) ) {
		return { command: "serve", args: argv };
	}

	switch( first ) {
	case "serve":
		return { command: "serve", args: argv.slice( 1 ) };
	case "deploy":
		return { command: "deploy", args: argv.slice( 1 ) };
	default:
		throw new Error( `Unknown command: ${first}` );
	}
}

async function runServe( argv: string[] ): Promise<void> {
	const parsed = parseCliArgs( argv );

	if( parsed.helpRequested ) {
		printHelp();
		return;
	}

	if( parsed.versionRequested ) {
		const version = await readPackageVersion();
		process.stdout.write( `${version}\n` );
		return;
	}

	const options = await buildServiceOptions( parsed.values );
	const host = parsed.values.host ?? process.env.COMFYCONFIG_HOST ?? "0.0.0.0";
	const port = parsePort( parsed.values.port ?? process.env.COMFYCONFIG_PORT );

	const server = await startConfigServer( {
		...options,
		host,
		port,
	} );

	const route = options.route ?? "/config";
	process.stdout.write( `ComfyConfig server listening on http://${host}:${port}${route}\n` );

	const shutdown = () => {
		server.close( () => process.stdout.write( "ComfyConfig server stopped\n" ) );
	};

	process.once( "SIGINT", shutdown );
	process.once( "SIGTERM", shutdown );
}

async function runDeploy( argv: string[] ): Promise<void> {
	let target: string | undefined;
	let args = [ ...argv ];

	if( args[ 0 ] && !args[ 0 ].startsWith( "-" ) ) {
		target = args[ 0 ];
		args = args.slice( 1 );
	}

	if( target && target !== "azure" ) {
		throw new Error( `Unsupported deploy target: ${target}` );
	}

	if( args.some( isHelpFlag ) ) {
		printDeployHelp();
		return;
	}

	await executeDeployScript( args );
}

function isHelpFlag( value: string ): boolean {
	return value === "--help" || value === "-h";
}

async function executeDeployScript( args: string[] ): Promise<void> {
	const scriptUrl = new URL( "../scripts/deploy-azure.mjs", import.meta.url );
	const scriptPath = fileURLToPath( scriptUrl );
	const child = spawn( process.execPath, [ scriptPath, ...args ], {
		stdio: "inherit",
		env: process.env,
	} );

	const exitCode = await new Promise<number | null>( ( resolve, reject ) => {
		child.on( "error", reject );
		child.on( "close", resolve );
	} );

	if( exitCode !== 0 ) {
		process.exitCode = exitCode ?? 1;
	}
}

function printDeployHelp(): void {
	const message = "Usage: comfyconfig deploy [azure] [options]\n\n" +
		"Runs the bundled Azure deployment helper. Any additional options are forwarded " +
		"to scripts/deploy-azure.mjs.\n\n" +
		"Examples:\n" +
		"  comfyconfig deploy --resource-group my-rg --function-app my-func --config-path ./config/features.json\n" +
		"  comfyconfig deploy azure --yes --provider file --config-path ./config/features.json\n\n" +
		"Environment variables (COMFYCONFIG_*) map to the same flags. Refer to the project README for a full parameter list.\n";

	process.stdout.write( message );
}

function parseCliArgs( argv: string[] ): ParsedArgs {
	const values: ParsedArgs["values"] = {};
	let helpRequested = false;
	let versionRequested = false;

	const knownFlags: Record<string, Flag> = {
		"--provider": "provider",
		"--endpoint": "endpoint",
		"--file": "file",
		"--token": "token",
		"--ttl": "ttl",
		"--route": "route",
		"--port": "port",
		"--host": "host",
		"--config": "config",
		"--user-header": "userHeader",
		"--help": "help",
		"-h": "help",
		"--version": "version",
		"-v": "version",
	};

	for( let index = 0; index < argv.length; index += 1 ) {
		const arg = argv[ index ];

		if( arg === "--" ) {
			break;
		}

		if( arg.startsWith( "--" ) && arg.includes( "=" ) ) {
			const [ flag, rawValue ] = arg.split( "=", 2 );
			const mapped = knownFlags[ flag ];

			if( !mapped ) {
				throw new Error( `Unknown flag: ${flag}` );
			}

			if( mapped === "help" ) {
				helpRequested = true;
				continue;
			}

			if( mapped === "version" ) {
				versionRequested = true;
				continue;
			}

			values[ mapped ] = rawValue;
			continue;
		}

		const mapped = knownFlags[ arg ];

		if( !mapped ) {
			throw new Error( `Unknown flag: ${arg}` );
		}

		if( mapped === "help" ) {
			helpRequested = true;
			continue;
		}

		if( mapped === "version" ) {
			versionRequested = true;
			continue;
		}

		const value = argv[ index + 1 ];

		if( value === undefined ) {
			throw new Error( `Flag ${arg} requires a value` );
		}

		values[ mapped ] = value;
		index += 1;
	}

	return { values, helpRequested, versionRequested };
}

async function buildServiceOptions( values: ParsedArgs["values"] ): Promise<ConfigServiceOptions> {
	const providerType = values.provider ?? process.env.COMFYCONFIG_PROVIDER;

	if( !providerType ) {
		throw new Error( "Missing provider. Use --provider=<azure|file|http> or set COMFYCONFIG_PROVIDER." );
	}

	const provider = resolveProviderInput( providerType, values );
	const ttlMs = parseTtl( values.ttl ?? process.env.COMFYCONFIG_TTL );
	const route = values.route ?? process.env.COMFYCONFIG_ROUTE;
	const authToken = values.token ?? process.env.COMFYCONFIG_TOKEN;
	const hooksModule = values.config ?? process.env.COMFYCONFIG_CONFIG;
 	const userHeader = values.userHeader ?? process.env.COMFYCONFIG_USER_HEADER;

	const options: ConfigServiceOptions = {
		provider,
		ttlMs,
		authToken,
		route,
	};

	if( hooksModule ) {
		const hooks = await loadHookModule( hooksModule );

		if( hooks.beforeSend ) {
			options.beforeSend = hooks.beforeSend;
		}

		if( hooks.onError ) {
			options.onError = hooks.onError;
		}

		if( hooks.middlewares ) {
			options.middlewares = hooks.middlewares;
		}

		if( hooks.resolveUserId ) {
			options.resolveUserId = hooks.resolveUserId;
		}
	}

	if( !options.resolveUserId && userHeader ) {
		const headerName = userHeader.toLowerCase();
		options.resolveUserId = ( request ) => request.headers[ headerName ];
	}

	return options;
}

function resolveProviderInput( providerType: string, values: ParsedArgs["values"] ): ProviderOptions | ConfigProvider {
	switch( providerType ) {
	case "azure": {
		const endpoint = values.endpoint ?? process.env.COMFYCONFIG_ENDPOINT;

		if( !endpoint ) {
			throw new Error( "Azure provider requires --endpoint or COMFYCONFIG_ENDPOINT." );
		}

		return { kind: "azure", endpoint };
	}
	case "file": {
		const filePath = values.file ?? process.env.COMFYCONFIG_FILE;

		if( !filePath ) {
			throw new Error( "File provider requires --file or COMFYCONFIG_FILE." );
		}

		return { kind: "file", path: path.resolve( process.cwd(), filePath ) };
	}
	case "http": {
		const endpoint = values.endpoint ?? process.env.COMFYCONFIG_ENDPOINT;

		if( !endpoint ) {
			throw new Error( "HTTP provider requires --endpoint or COMFYCONFIG_ENDPOINT." );
		}

		return { kind: "http", endpoint };
	}
	default:
		throw new Error( `Unsupported provider: ${providerType}` );
	}
}

function parseTtl( value: string | undefined ): number | undefined {
	if( value === undefined ) {
		return undefined;
	}

	const ttl = Number.parseInt( value, 10 );

	if( Number.isNaN( ttl ) || ttl < 0 ) {
		throw new Error( `Invalid TTL value: ${value}` );
	}

	return ttl;
}

function parsePort( raw: string | undefined ): number {
	if( raw === undefined ) {
		return 3000;
	}

	const port = Number.parseInt( raw, 10 );

	if( Number.isNaN( port ) || port <= 0 ) {
		throw new Error( `Invalid port: ${raw}` );
	}

	return port;
}

async function loadHookModule( modulePath: string ): Promise<HookExports> {
	const resolvedPath = path.resolve( process.cwd(), modulePath );
	const moduleUrl = pathToFileURL( resolvedPath ).href;
	const imported = await import( moduleUrl );
	const candidate = typeof imported.default === "object" && imported.default !== null ? imported.default : {};

	const beforeSend = selectFunction( imported.beforeSend, candidate.beforeSend );
	const onError = selectFunction( imported.onError, candidate.onError );
	const middlewares = selectMiddlewareArray( imported.middlewares ?? candidate.middlewares );
	const resolveUserId = selectFunction( imported.resolveUserId, candidate.resolveUserId );

	return { beforeSend, onError, middlewares, resolveUserId };
}

function selectFunction<T extends ( ...args: any[] ) => any>(
	...candidates: Array<T | undefined>
): T | undefined {
	for( const candidate of candidates ) {
		if( typeof candidate === "function" ) {
			return candidate;
		}
	}

	return undefined;
}

function selectMiddlewareArray( value: unknown ): ConfigServiceOptions["middlewares"] | undefined {
	if( value === undefined ) {
		return undefined;
	}

	if( Array.isArray( value ) ) {
		const middlewares = value.filter( Boolean );

		if( middlewares.every( ( entry ) => typeof entry === "function" ) ) {
			return middlewares as ConfigServiceOptions["middlewares"];
		}
	}

	throw new Error( "Expected middlewares export to be an array of functions." );
}

async function readPackageVersion(): Promise<string> {
	const packageJsonPath = new URL( "../package.json", import.meta.url );
	const raw = await readFile( packageJsonPath, "utf8" );
	const pkg = JSON.parse( raw ) as { version?: string };
	return pkg.version ?? "0.0.0";
}

function printHelp(): void {
	const message = "Usage:\n" +
		"  comfyconfig serve [options]\n" +
		"  comfyconfig deploy [azure] [options]\n\n" +
		"Serve options:\n" +
		"  --provider <azure|file|http>   Provider type to use.\n" +
		"  --endpoint <url>               Endpoint for azure/http providers.\n" +
		"  --file <path>                  Path to local feature JSON (file provider).\n" +
		"  --token <token>                Bearer token for the HTTP provider.\n" +
		"  --ttl <ms>                     Cache TTL in milliseconds.\n" +
		"  --route <path>                 Route to mount (default: /config).\n" +
		"  --port <number>                Port to listen on (default: 3000).\n" +
		"  --host <hostname>              Host to bind (default: 0.0.0.0).\n" +
		"  --config <module>              Module exporting beforeSend/middlewares hooks.\n" +
		"  --user-header <name>           Header used to resolve the user id.\n" +
		"  -h, --help                     Show this help.\n" +
		"  -v, --version                  Show CLI version.\n\n" +
		"Run 'comfyconfig deploy --help' for Azure deployment guidance.\n";

	process.stdout.write( message );
}

await main();
