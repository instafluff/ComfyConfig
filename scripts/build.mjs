#!/usr/bin/env node
import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const outDir = path.resolve( root, "build" );
const entryModule = path.resolve( root, "src/index.ts" );
const entryBrowser = path.resolve( root, "src/browser.ts" );
const entryServer = path.resolve( root, "src/server.ts" );
const entryCli = path.resolve( root, "src/cli.ts" );

const builds = [
	{
		name: "module",
		entry: entryModule,
		outfile: path.join( outDir, "index.js" ),
		format: "esm",
		platform: "node",
		target: "node22",
		external: [ "@azure/app-configuration", "@azure/identity" ],
	},
	{
		name: "browser",
		entry: entryBrowser,
		outfile: path.join( outDir, "comfyconfig.global.js" ),
		format: "iife",
		platform: "browser",
		target: "es2018",
		globalName: "ComfyConfig",
		external: [],
	},
	{
		name: "server",
		entry: entryServer,
		outfile: path.join( outDir, "server.js" ),
		format: "esm",
		platform: "node",
		target: "node22",
		external: [ "express", "@azure/app-configuration", "@azure/identity" ],
		minify: false,
	},
	{
		name: "cli",
		entry: entryCli,
		outfile: path.join( outDir, "cli.js" ),
		format: "esm",
		platform: "node",
		target: "node22",
		external: [ "express", "@azure/app-configuration", "@azure/identity" ],
		minify: false,
	},
];

await mkdir( outDir, { recursive: true } );

for( const config of builds ) {
	const result = await build( {
		entryPoints: [ config.entry ],
		outfile: config.outfile,
		bundle: true,
		sourcemap: true,
		metafile: true,
		minify: config.minify ?? true,
		format: config.format,
		platform: config.platform,
		target: config.target,
		globalName: config.globalName,
		external: config.external,
		logLevel: "info",
		tsconfig: path.resolve( root, "tsconfig.json" ),
		define: {
			"process.env.NODE_ENV": JSON.stringify( process.env.NODE_ENV ?? "production" ),
		},
	} );

	const metaPath = path.join( outDir, `${config.name}.meta.json` );
	await writeFile( metaPath, JSON.stringify( result.metafile, null, 2 ) );

	const outputKey = Object.keys( result.metafile.outputs ).find( ( key ) =>
		key.endsWith( path.basename( config.outfile ) ),
	);

	if( outputKey ) {
		const bytes = result.metafile.outputs[ outputKey ].bytes;
		const sizeKb = ( bytes / 1024 ).toFixed( 2 );
		console.log( `[build:${config.name}] ${path.relative( root, config.outfile )} → ${sizeKb} kB` );
	}
}
