#!/usr/bin/env node
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline/promises";
import { createHash } from "node:crypto";
import { dirname, basename, extname, join, resolve, isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
	access,
	copyFile,
	cp,
	mkdtemp,
	mkdir,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
const moduleDir = dirname( fileURLToPath( import.meta.url ) );
const rootDir = resolve( moduleDir, ".." );
const templatesDir = join( rootDir, "templates", "azure-function" );
const defaultTemplateDir = join( templatesDir, "config" );
const hostTemplatePath = join( templatesDir, "host.json" );
const packageTemplatePath = join( templatesDir, "package.json" );
const packageJsonPath = join( rootDir, "package.json" );
const appConfigTemplatePath = join( rootDir, "infra", "appconfig.bicep" );
const functionAppTemplatePath = join( rootDir, "infra", "functionapp.bicep" );

const flagMap = new Map( [
	[ "resource-group", "resourceGroup" ],
	[ "region", "region" ],
	[ "function-app", "functionApp" ],
	[ "storage-account", "storageAccount" ],
	[ "subscription", "subscription" ],
	[ "handler", "handler" ],
	[ "template", "templateDir" ],
	[ "function-name", "functionName" ],
	[ "app-config-endpoint", "appConfigEndpoint" ],
	[ "use-app-config", "useAppConfig" ],
	[ "provider", "provider" ],
	[ "config-path", "configPath" ],
	[ "label", "label" ],
	[ "sync-azure", "syncAzure" ],
	[ "app-config-name", "appConfigName" ],
	[ "app-config-sku", "appConfigSku" ],
	[ "app-config-reader-principal", "appConfigReaderPrincipal" ],
	[ "app-config-reader-type", "appConfigReaderType" ],
	[ "skip-build", "skipBuild" ],
	[ "keep-temp", "keepTemp" ],
	[ "yes", "yes" ],
] );

const booleanFlags = new Set( [ "skip-build", "keep-temp", "yes", "sync-azure", "use-app-config" ] );

const envMap = new Map( [
	[ "resourceGroup", "COMFYCONFIG_AZURE_RESOURCE_GROUP" ],
	[ "region", "COMFYCONFIG_AZURE_REGION" ],
	[ "functionApp", "COMFYCONFIG_AZURE_FUNCTION_APP" ],
	[ "storageAccount", "COMFYCONFIG_AZURE_STORAGE_ACCOUNT" ],
	[ "subscription", "COMFYCONFIG_AZURE_SUBSCRIPTION" ],
	[ "handler", "COMFYCONFIG_AZURE_HANDLER" ],
	[ "templateDir", "COMFYCONFIG_AZURE_TEMPLATE" ],
	[ "functionName", "COMFYCONFIG_AZURE_FUNCTION_NAME" ],
	[ "appConfigEndpoint", "COMFYCONFIG_APP_CONFIG_ENDPOINT" ],
	[ "useAppConfig", "COMFYCONFIG_USE_APP_CONFIG" ],
	[ "provider", "COMFYCONFIG_DEPLOY_PROVIDER" ],
	[ "configPath", "COMFYCONFIG_CONFIG_SOURCE" ],
	[ "label", "COMFYCONFIG_APP_CONFIG_LABEL" ],
	[ "syncAzure", "COMFYCONFIG_SYNC_AZURE" ],
	[ "appConfigName", "COMFYCONFIG_APP_CONFIG_NAME" ],
	[ "appConfigSku", "COMFYCONFIG_APP_CONFIG_SKU" ],
	[ "appConfigReaderPrincipal", "COMFYCONFIG_APP_CONFIG_READER" ],
	[ "appConfigReaderType", "COMFYCONFIG_APP_CONFIG_READER_TYPE" ],
] );

process.on( "unhandledRejection", ( error ) => {
	console.error( error );
	process.exitCode = 1;
} );

await main();

async function main() {
	const rawArgs = parseArgs( process.argv.slice( 2 ) );
	applyEnv( rawArgs );
	const options = await resolveOptions( rawArgs );

	if( !options.skipBuild ) {
		console.log( "🏗️  Building ComfyConfig package..." );
		await runCommand( "npm", [ "run", "build" ], { cwd: rootDir } );
	}

	console.log( "📦  Preparing Azure Function package..." );
	const { stagingRoot, zipPath } = await createFunctionPackage( options );

	try {
		await ensureAzureLogin( options.subscription );
		await ensureResourceGroup( options );
		await reuseExistingInfrastructure( options );
		await deployFunctionInfrastructure( options );
		if( options.provider === "azure" ) {
			const { endpoint, principalId } = await ensureAppConfiguration( options );
			if( !endpoint ) {
				throw new Error( "Failed to determine Azure App Configuration endpoint." );
			}
			options.appConfigEndpoint = endpoint;
			options.shouldProvisionAppConfig = false;
			if( principalId ) {
				options.appConfigPrincipalId = principalId;
			}
		}
		await deployPackage( options, zipPath );

		console.log( "✅  Deployment complete." );
		console.log( `🌐  Function URL: https://${options.functionApp}.azurewebsites.net/api/${options.functionName}` );

		if( options.appConfigEndpoint ) {
			console.log( "🔗  Remember to authorise your Function App to read from Azure App Configuration." );
		}
	}
	finally {
		if( options.keepTemp ) {
			console.log( `ℹ️  Temporary build folder preserved at ${stagingRoot}` );
		}
		else {
			await rm( stagingRoot, { recursive: true, force: true } );
		}
	}
}

function parseArgs( argv ) {
	const values = {};

	for( let index = 0; index < argv.length; index += 1 ) {
		const raw = argv[ index ];

		if( !raw.startsWith( "--" ) ) {
			throw new Error( `Unknown argument: ${raw}` );
		}

		const [ flagPart, valuePart ] = raw.slice( 2 ).split( "=", 2 );
		const mapped = flagMap.get( flagPart );

		if( !mapped ) {
			throw new Error( `Unsupported flag: --${flagPart}` );
		}

		if( booleanFlags.has( flagPart ) ) {
			values[ mapped ] = true;
			continue;
		}

		if( valuePart !== undefined ) {
			values[ mapped ] = valuePart;
			continue;
		}

		const next = argv[ index + 1 ];
		if( next === undefined ) {
			throw new Error( `Flag --${flagPart} requires a value` );
		}

		values[ mapped ] = next;
		index += 1;
	}

	return values;
}

function applyEnv( target ) {
	for( const [ key, envKey ] of envMap.entries() ) {
		if( target[ key ] !== undefined ) {
			continue;
		}

		const value = process.env[ envKey ];
		if( value !== undefined ) {
			target[ key ] = value;
		}
	}
}

async function resolveOptions( raw ) {
	if( raw.useAppConfig ) {
		const explicitProvider = typeof raw.provider === "string" ? raw.provider.toLowerCase() : undefined;
		if( explicitProvider && explicitProvider !== "azure" ) {
			throw new Error( "--use-app-config cannot be combined with a non-azure provider." );
		}
		raw.provider = "azure";
	}

	const templateDir = resolvePath( raw.templateDir ?? defaultTemplateDir );
	await ensurePathExists( templateDir, "template directory" );

	const handlerPath = resolvePath( raw.handler ?? join( templateDir, "index.ts" ) );
	await ensurePathExists( handlerPath, "handler" );

	const usingDefaultTemplate = templateDir === defaultTemplateDir && handlerPath === join( defaultTemplateDir, "index.ts" );

	const functionName = raw.functionName ?? basename( templateDir );
	if( !functionName ) {
		throw new Error( "Unable to determine function name." );
	}

	const libraryPackage = JSON.parse( await readFile( packageJsonPath, "utf8" ) );
	const projectNameCandidate = typeof libraryPackage.name === "string" && libraryPackage.name.trim().length > 0
		? libraryPackage.name.trim()
		: basename( rootDir );
	const projectSlug = slugify( projectNameCandidate ) || "config";

	const region = raw.region ?? "eastus";
	const resourceGroup = raw.resourceGroup ?? generateResourceGroupName( projectSlug, region );
	const functionApp = raw.functionApp ?? generateFunctionAppName( projectSlug, functionName, region );
	const storageAccount = raw.storageAccount ?? generateStorageAccountName( projectSlug, functionName, region );
	const subscription = raw.subscription ?? process.env.AZURE_SUBSCRIPTION_ID ?? process.env.AZ_SUBSCRIPTION_ID;
	const appConfigEndpoint = normalizeOptionalString( raw.appConfigEndpoint ?? process.env.APP_CONFIG_ENDPOINT );
	const provider = ( raw.provider ?? "" ).toLowerCase() || ( appConfigEndpoint ? "azure" : "file" );
	const rawConfigPath = raw.configPath ?? "config/features.json";
	const configPath = resolvePath( rawConfigPath );
	const configDestination = isAbsolute( rawConfigPath ) ? "config/features.json" : rawConfigPath;
	const label = normalizeOptionalString( raw.label ?? process.env.COMFYCONFIG_APP_CONFIG_LABEL );
	const syncAzure = toBoolean( raw.syncAzure ?? process.env.COMFYCONFIG_SYNC_AZURE );
	const providedAppConfigName = normalizeOptionalString( raw.appConfigName );
	const appConfigBase = `${projectSlug}-${functionName}-${region}`;
	const appConfigName = providedAppConfigName ?? generateAppConfigName( appConfigBase );
	const appConfigSku = normalizeOptionalString( raw.appConfigSku );
	const appConfigReaderPrincipal = normalizeOptionalString( raw.appConfigReaderPrincipal );
	const appConfigReaderType = normalizeOptionalString( raw.appConfigReaderType );
	const shouldProvisionAppConfig = provider === "azure" && !appConfigEndpoint;

	const skipBuild = Boolean( raw.skipBuild );
	const keepTemp = Boolean( raw.keepTemp );
	const yes = Boolean( raw.yes );

	await ensurePathExists( hostTemplatePath, "Azure host.json template" );
	await ensurePathExists( packageTemplatePath, "Azure package.json template" );
	await ensurePathExists( functionAppTemplatePath, "Function App Bicep template" );
	if( shouldProvisionAppConfig ) {
		await ensurePathExists( appConfigTemplatePath, "App Configuration Bicep template" );
	}

	if( provider === "file" ) {
		await ensurePathExists( configPath, "feature config" );
	}
	else if( provider === "azure" ) {
		// App Configuration will be provisioned later if needed.
	}
	else {
		throw new Error( `Unsupported provider: ${provider}` );
	}

	const options = {
		templateDir,
		handler: handlerPath,
		functionName,
		resourceGroup,
		region,
		functionApp,
		storageAccount,
		storageAccountProvided: Boolean( raw.storageAccount ),
		subscription,
		appConfigEndpoint,
		provider,
		configPath,
		configDestination,
		label,
		syncAzure,
		functionPrincipalId: undefined,
		appConfigName,
		appConfigNameProvided: Boolean( providedAppConfigName ),
		appConfigSku,
		appConfigReaderPrincipal,
		appConfigReaderType,
		shouldProvisionAppConfig,
		appConfigPrincipalId: undefined,
		skipBuild,
		keepTemp,
		yes,
		libraryVersion: libraryPackage.version ?? "0.0.0",
		usingDefaultTemplate,
	};

	await confirmOptions( options );

	return options;
}

async function confirmOptions( options ) {
	console.log( "📋  Deployment plan:" );
	console.log( `   Resource Group:  ${options.resourceGroup}` );
	console.log( `   Region:          ${options.region}` );
	console.log( `   Function App:    ${options.functionApp}` );
	console.log( `   Storage Account: ${options.storageAccount}` );
	console.log( `   Function Name:   ${options.functionName}` );
	console.log( `   Handler:         ${options.handler}` );
	console.log( `   Template Dir:    ${options.templateDir}` );
	console.log( `   Provider:        ${options.provider}` );
	if( options.provider === "file" ) {
		console.log( `   Config Source:   ${options.configPath}` );
		console.log( `   Package Path:    ${options.configDestination}` );
		console.log( `   Label:           (n/a)` );
		console.log( `   Sync Azure:      disabled` );
	}
	else if( options.provider === "azure" ) {
		const nameDisplay = options.shouldProvisionAppConfig || options.appConfigNameProvided
			? options.appConfigName
			: "(using existing endpoint)";
		console.log( `   App Config Name: ${nameDisplay}` );
		console.log( `   App Config URL:  ${options.appConfigEndpoint ?? "(will be provisioned)"}` );
		console.log( `   App Config SKU:  ${options.appConfigSku ?? "Standard (default)"}` );
		const readerType = options.appConfigReaderType ?? ( options.appConfigReaderPrincipal ? "ServicePrincipal" : undefined );
		const readerInfo = options.appConfigReaderPrincipal
			? `${options.appConfigReaderPrincipal}${readerType ? ` (${readerType})` : ""}`
			: "(none)";
		console.log( `   Reader Principal: ${readerInfo}` );
		console.log( `   Provision Store: ${options.shouldProvisionAppConfig ? "yes" : "no"}` );
		console.log( `   Label:           ${options.label ?? "(not set)"}` );
		console.log( `   Sync Azure:      ${options.syncAzure ? "enabled" : "disabled"}` );
	}
	else {
		console.log( "   Provider details: (custom)" );
	}
	console.log( `   Subscription:    ${options.subscription ?? "(default)"}` );

	if( options.yes ) {
		return;
	}

	const rl = createInterface( {
		input: process.stdin,
		output: process.stdout,
	} );

	const answer = ( await rl.question( "Proceed with deployment? (y/N) " ) ).trim().toLowerCase();
	await rl.close();

	if( answer !== "y" && answer !== "yes" ) {
		console.log( "Deployment cancelled." );
		process.exit( 0 );
	}
}

async function createFunctionPackage( options ) {
	const stagingRoot = await mkdtemp( join( tmpdir(), "comfyconfig-func-" ) );
	const functionDir = join( stagingRoot, options.functionName );
	await mkdir( functionDir, { recursive: true } );

	await cp( options.templateDir, functionDir, { recursive: true } );

	const functionJsonPath = join( functionDir, "function.json" );
	const functionJson = JSON.parse( await readFile( functionJsonPath, "utf8" ) );
	functionJson.scriptFile = "index.js";
	await writeFile( functionJsonPath, JSON.stringify( functionJson, null, 2 ) + "\n" );

	await ensurePathExists( join( rootDir, "build", "index.js" ), "comfyconfig build output (index.js)" );
	await ensurePathExists( join( rootDir, "build", "server.js" ), "comfyconfig build output (server.js)" );

	const handlerTarget = join( functionDir, "index.js" );
	const extension = extname( options.handler ).toLowerCase();
	const isSupported = [ ".ts", ".tsx", ".js", ".mjs", ".cjs" ].includes( extension );

	if( !isSupported ) {
		throw new Error( `Unsupported handler extension: ${extension}` );
	}

	await build( {
		entryPoints: [ options.handler ],
		outfile: handlerTarget,
		bundle: true,
		platform: "node",
		target: "node22",
		format: "cjs",
		sourcemap: false,
		minify: false,
		logLevel: "silent",
		absWorkingDir: rootDir,
		tsconfig: join( rootDir, "tsconfig.json" ),
		alias: {
			"comfyconfig": join( rootDir, "build", "index.js" ),
			"comfyconfig/index": join( rootDir, "build", "index.js" ),
			"comfyconfig/server": join( rootDir, "build", "server.js" ),
			"comfyconfig/server.js": join( rootDir, "build", "server.js" ),
			"comfyconfig/server/index": join( rootDir, "build", "server.js" ),
			"comfyconfig/server/index.js": join( rootDir, "build", "server.js" ),
		},
		external: [],
	} );

	const templateHandlerCopy = join( functionDir, basename( options.handler ) );
	if( templateHandlerCopy !== handlerTarget ) {
		await rm( templateHandlerCopy, { force: true } );
	}

	if( options.provider === "file" ) {
		const destination = resolve( functionDir, options.configDestination );
		const safeRoot = `${resolve( functionDir )}${sep}`;
		if( !destination.startsWith( safeRoot ) ) {
			throw new Error( `Config destination escapes function directory: ${options.configDestination}` );
		}

		await mkdir( dirname( destination ), { recursive: true } );
		await copyFile( options.configPath, destination );
	}

	await copyFile( hostTemplatePath, join( stagingRoot, "host.json" ) );

	const packageTemplate = JSON.parse( await readFile( packageTemplatePath, "utf8" ) );
	packageTemplate.version = options.libraryVersion;

	await writeFile( join( stagingRoot, "package.json" ), JSON.stringify( packageTemplate, null, 2 ) + "\n" );

	const zipPath = join( stagingRoot, `comfyconfig-${options.functionName}.zip` );
	await runCommand( "zip", [ "-r", zipPath, "." ], { cwd: stagingRoot } );

	return { stagingRoot, zipPath };
}

async function ensureAzureLogin( subscription ) {
	try {
		await runCommand( "az", appendSubscription( [ "account", "show", "--output", "none" ], subscription ), { capture: false } );
	}
	catch ( error ) {
		throw new Error( "Azure CLI authentication required. Run `az login` and try again." );
	}
}

async function ensureResourceGroup( options ) {
	const showArgs = appendSubscription( [
		"group",
		"show",
		"--name", options.resourceGroup,
		"--query", "{name:name,location:location}",
		"--output", "json",
	], options.subscription );

	try {
		const { stdout } = await runCommand( "az", showArgs, { capture: true } );
		const payload = parseJson( stdout );
		if( payload?.location ) {
			const normalized = String( payload.location ).trim();
			if( normalized && normalized.toLowerCase() !== options.region.toLowerCase() ) {
				console.log( `☁️  Resource group already exists in ${normalized}. Reusing existing location.` );
				options.region = normalized;
			}
			return;
		}
	}
	catch {
		// Group does not exist; proceed to create it.
	}

	await runCommand( "az", appendSubscription( [
		"group",
		"create",
		"--name", options.resourceGroup,
		"--location", options.region,
		"--output", "none",
	], options.subscription ), {} );
}

async function reuseExistingInfrastructure( options ) {
	if( options.storageAccountProvided ) {
		return;
	}

	const showArgs = appendSubscription( [
		"functionapp",
		"show",
		"--name", options.functionApp,
		"--resource-group", options.resourceGroup,
		"--query", "{name:name}",
		"--output", "json",
	], options.subscription );

	try {
		await runCommand( "az", showArgs, { capture: true } );
	}
	catch {
		return;
	}

	try {
		const { stdout } = await runCommand( "az", appendSubscription( [
			"functionapp",
			"config",
			"appsettings",
			"list",
			"--name", options.functionApp,
			"--resource-group", options.resourceGroup,
			"--output", "json",
		], options.subscription ), { capture: true } );
		const parsedSettings = parseJson( stdout );
		const settings = Array.isArray( parsedSettings ) ? parsedSettings : [];
		const storageSetting = settings.find( ( setting ) => setting?.name === "AzureWebJobsStorage" && typeof setting.value === "string" );
		if( !storageSetting ) {
			return;
		}
		const match = /AccountName=([^;]+)/i.exec( storageSetting.value );
		if( match && match[ 1 ] ) {
			options.storageAccount = match[ 1 ];
			console.log( `☁️  Reusing existing storage account ${options.storageAccount}.` );
		}
	}
	catch {
		// Ignore inability to read settings; fall back to generated name.
	}
}

async function ensureAppConfiguration( options ) {
	if( options.appConfigEndpoint ) {
		console.log( "☁️  Using existing Azure App Configuration endpoint." );
		return {
			endpoint: options.appConfigEndpoint,
			principalId: options.appConfigPrincipalId,
		};
	}

	console.log( "☁️  Ensuring Azure App Configuration store exists..." );
	const existing = await getExistingAppConfig( options );
	if( existing ) {
		console.log( "   • App Configuration already exists" );
		return existing;
	}

	const parameters = [
		`name=${options.appConfigName}`,
		`location=${options.region}`,
	];

	if( options.appConfigSku ) {
		parameters.push( `skuName=${options.appConfigSku}` );
	}

	if( options.appConfigReaderPrincipal ) {
		parameters.push( `readerPrincipalId=${options.appConfigReaderPrincipal}` );
		if( options.appConfigReaderType ) {
			parameters.push( `readerPrincipalType=${options.appConfigReaderType}` );
		}
	}

	const args = [
		"deployment",
		"group",
		"create",
		"--name", `comfyconfig-appconfig-${Date.now()}`,
		"--resource-group", options.resourceGroup,
		"--template-file", appConfigTemplatePath,
		"--parameters",
		...parameters,
		"--query", "{endpoint:properties.outputs.endpoint.value,principalId:properties.outputs.identityPrincipalId.value}",
		"--output", "json",
	];

	const { stdout } = await runCommand( "az", appendSubscription( args, options.subscription ), { capture: true } );
	const payload = parseJson( stdout );
	const endpoint = payload.endpoint ? String( payload.endpoint ).trim() : undefined;
	const principalId = payload.principalId ? String( payload.principalId ).trim() || undefined : undefined;

	if( !endpoint ) {
		throw new Error( "Failed to retrieve endpoint from App Configuration deployment." );
	}

	console.log( `   • App Configuration created via ${appConfigTemplatePath}` );
	if( principalId ) {
		console.log( `   • Managed identity principal id: ${principalId}` );
	}

	return { endpoint, principalId };
}

async function getExistingAppConfig( options ) {
	if( !options.appConfigName ) {
		return null;
	}

	try {
		const { stdout } = await runCommand( "az", appendSubscription( [
			"appconfig",
			"show",
			"--name", options.appConfigName,
			"--resource-group", options.resourceGroup,
			"--query", "{endpoint:endpoint,principalId:identity.principalId}",
			"--output", "json",
		], options.subscription ), { capture: true } );
		const payload = parseJson( stdout );
		const endpoint = payload.endpoint ? String( payload.endpoint ).trim() : undefined;
		if( !endpoint ) {
			return null;
		}

		const principalId = payload.principalId ? String( payload.principalId ).trim() || undefined : undefined;
		return { endpoint, principalId };
	}
	catch {
		return null;
	}
}

async function deployFunctionInfrastructure( options ) {
	console.log( "☁️  Deploying Azure Function infrastructure..." );

	const parameters = [
		`name=${options.functionApp}`,
		`location=${options.region}`,
		`storageAccountName=${options.storageAccount}`,
	];

	const args = [
		"deployment",
		"group",
		"create",
		"--name", `comfyconfig-function-${Date.now()}`,
		"--resource-group", options.resourceGroup,
		"--template-file", functionAppTemplatePath,
		"--parameters",
		...parameters,
		"--query", "{functionAppName:properties.outputs.functionAppName.value,storageAccountName:properties.outputs.storageAccountName.value,principalId:properties.outputs.principalId.value}",
		"--output", "json",
	];

	const { stdout } = await runCommand( "az", appendSubscription( args, options.subscription ), { capture: true } );
	const payload = parseJson( stdout );
	options.functionApp = payload.functionAppName ?? options.functionApp;
	options.storageAccount = payload.storageAccountName ?? options.storageAccount;
	if( payload.principalId ) {
		options.functionPrincipalId = payload.principalId;
	}
}

async function deployPackage( options, zipPath ) {
	console.log( "🚀  Deploying zip package to Azure..." );

	await runCommand( "az", appendSubscription( [
		"functionapp",
		"deployment",
		"source",
		"config-zip",
		"--name", options.functionApp,
		"--resource-group", options.resourceGroup,
		"--src", zipPath,
	], options.subscription ), {} );

	const settings = [
		`COMFYCONFIG_PROVIDER=${options.provider}`,
		`COMFYCONFIG_SYNC_AZURE=${options.syncAzure ? "1" : "0"}`,
		"WEBSITE_RUN_FROM_PACKAGE=1",
		"FUNCTIONS_WORKER_RUNTIME=node",
		"FUNCTIONS_EXTENSION_VERSION=~4",
		"WEBSITE_NODE_DEFAULT_VERSION=~22",
	];

	if( options.provider === "file" ) {
		settings.push( `COMFYCONFIG_CONFIG_PATH=${options.configDestination}` );
		settings.push( "APP_CONFIG_ENDPOINT=" );
	}
	else if( options.provider === "azure" ) {
		if( !options.appConfigEndpoint ) {
			throw new Error( "Azure provider requires an App Configuration endpoint." );
		}
		settings.push( "COMFYCONFIG_CONFIG_PATH=" );
		settings.push( `APP_CONFIG_ENDPOINT=${options.appConfigEndpoint}` );
	}

	if( options.label ) {
		settings.push( `COMFYCONFIG_APP_CONFIG_LABEL=${options.label}` );
	}
	else {
		settings.push( "COMFYCONFIG_APP_CONFIG_LABEL=" );
	}

	await runCommand( "az", appendSubscription( [
		"functionapp",
		"config",
		"appsettings",
		"set",
		"--name", options.functionApp,
		"--resource-group", options.resourceGroup,
		"--settings",
		...settings,
		"--output", "none",
	], options.subscription ), {} );
}

function appendSubscription( args, subscription ) {
	if( !subscription ) {
		return args;
	}

	return [ ...args, "--subscription", subscription ];
}

function generateResourceGroupName( projectSlug, region ) {
	const base = projectSlug || "config";
	const regionSlug = slugify( region ) || "global";
	let name = `${base}-${regionSlug}-rg`.replace( /-+/g, "-" );
	if( name.length > 80 ) {
		name = name.slice( 0, 80 ).replace( /-+$/, "" );
	}
	if( name.length === 0 ) {
		name = `${base}-rg`.slice( 0, 80 );
	}
	return name;
}

function generateFunctionAppName( projectSlug, base, region ) {
	const safeProject = ensureStartsWithLetter( projectSlug || "config" );
	const baseSlug = slugify( base ) || "function";
	const regionSlug = slugify( region ) || "global";
	const prefix = `${safeProject}-`;
	const suffix = `-${regionSlug}`;
	const maxLength = 60;
	let budgetForBase = maxLength - prefix.length - suffix.length;
	if( budgetForBase < 1 ) {
		budgetForBase = 1;
	}
	let trimmedBase = baseSlug.slice( 0, budgetForBase ).replace( /-+$/g, "" );
	if( !trimmedBase ) {
		trimmedBase = "func";
	}
	let name = `${prefix}${trimmedBase}${suffix}`.replace( /-+/g, "-" );
	if( name.length > maxLength ) {
		name = name.slice( 0, maxLength ).replace( /-+$/, "" );
	}
	if( name.length < 6 ) {
		name = ( name + "aaaaaa" ).slice( 0, 6 );
	}
	if( !/^[a-z]/.test( name ) ) {
		name = `a${name.slice( 1 ) || "aaaaa"}`;
	}
	return name;
}

function generateStorageAccountName( projectSlug, base, region ) {
	const compactProject = ( projectSlug || "config" ).replace( /[^a-z0-9]/g, "" );
	const compactFunction = ( slugify( base ) || "function" ).replace( /[^a-z0-9]/g, "" );
	const compactRegion = ( slugify( region ) || "global" ).replace( /[^a-z0-9]/g, "" );
	const prefixSource = `${compactProject}${compactFunction}${compactRegion}`.replace( /[^a-z0-9]/g, "" ).toLowerCase();
	const prefix = prefixSource.slice( 0, 12 ) || "config";
	const hash = deterministicHash( `${projectSlug}:${base}:${region}:storage` ).slice( 0, 12 );
	let name = ( prefix + hash ).slice( 0, 24 );
	if( name.length < 3 ) {
		name = name.padEnd( 3, "0" );
	}
	if( !/^[a-z]/.test( name ) ) {
		name = `a${name.slice( 1 ) || "aa"}`;
	}
	return name;
}

function generateAppConfigName( base ) {
	const cleaned = base.replace( /[^a-z0-9-]/gi, "" ).toLowerCase() || "comfyconfig";
	let slug = cleaned.replace( /-+/g, "-" ).replace( /^-+|-+$/g, "" );
	if( !slug ) {
		slug = "comfyconfig";
	}
	if( slug.length > 40 ) {
		slug = slug.slice( 0, 40 ).replace( /-+$/, "" );
	}
	const hash = deterministicHash( `${base}:appconfig` ).slice( 0, 6 );
	let name = `${slug}-${hash}`;
	if( name.length > 50 ) {
		const available = 50 - ( hash.length + 1 );
		let shortened = slug.slice( 0, available ).replace( /-+$/, "" );
		if( !shortened ) {
			shortened = slug.slice( 0, available ) || "comfyconfig";
		}
		name = `${shortened}-${hash}`;
	}
	if( name.length < 5 ) {
		name = name.padEnd( 5, "0" );
	}
	return name;
}

function normalizeOptionalString( value ) {
	if( value === undefined || value === null ) {
		return undefined;
	}

	const normalized = String( value ).trim();
	return normalized.length > 0 ? normalized : undefined;
}

function toBoolean( value ) {
	if( value === undefined || value === null ) {
		return false;
	}

	if( typeof value === "boolean" ) {
		return value;
	}

	const normalized = String( value ).trim().toLowerCase();
	if( [ "true", "1", "yes", "y" ].includes( normalized ) ) {
		return true;
	}
	if( [ "false", "0", "no", "n" ].includes( normalized ) ) {
		return false;
	}

	return Boolean( value );
}

function parseJson( text ) {
	const source = typeof text === "string" ? text.trim() : "";
	if( !source ) {
		return {};
	}

	try {
		return JSON.parse( source );
	}
	catch ( error ) {
		throw new Error( `Failed to parse JSON output from Azure CLI: ${error instanceof Error ? error.message : error}` );
	}
}

function deterministicHash( value ) {
	return createHash( "sha1" ).update( value ).digest( "hex" );
}

function ensureStartsWithLetter( value, fallback = "app" ) {
	if( !value ) {
		return fallback;
	}
	const trimmed = value.replace( /^[^a-z]+/, "" );
	if( /^[a-z]/.test( trimmed ) ) {
		return trimmed;
	}
	return fallback;
}

function slugify( value ) {
	return String( value ?? "" )
		.trim()
		.toLowerCase()
		.replace( /[^a-z0-9]+/g, "-" )
		.replace( /^-+|-+$/g, "" );
}

function resolvePath( target ) {
	if( !target ) {
		return target;
	}

	return resolve( process.cwd(), target );
}

async function ensurePathExists( path, description ) {
	try {
		await access( path );
	}
	catch {
		throw new Error( `Unable to access ${description} at ${path}` );
	}
}

async function runCommand( command, args, options = {} ) {
	const { cwd, capture = false } = options;
	return new Promise( ( resolvePromise, rejectPromise ) => {
		const child = spawn( command, args, {
			cwd,
			env: process.env,
			shell: false,
			stdio: capture ? [ "ignore", "pipe", "pipe" ] : "inherit",
		} );

		let stdout = "";
		let stderr = "";

		if( capture ) {
			child.stdout?.on( "data", ( chunk ) => {
				stdout += chunk.toString();
			} );

			child.stderr?.on( "data", ( chunk ) => {
				stderr += chunk.toString();
			} );
		}

		child.on( "error", ( error ) => rejectPromise( error ) );

		child.on( "close", ( code ) => {
			if( code !== 0 ) {
				const error = new Error( `Command failed: ${command} ${args.join( " " )}` );
				if( capture ) {
					error.stdout = stdout;
					error.stderr = stderr;
				}
				rejectPromise( error );
				return;
			}

			resolvePromise( { stdout, stderr } );
		} );
	} );
}
