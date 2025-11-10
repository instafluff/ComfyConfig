import { HttpConfigProvider } from "./http.js";
import type { FeatureConfig } from "../types.js";

describe( "HttpConfigProvider", () => {
	afterEach( () => {
		jest.restoreAllMocks();
	} );

	test( "sends x-user-id header when a user id is provided", async () => {
		const provider = new HttpConfigProvider( "https://example.com/config" );
		const payload: FeatureConfig = { features: [] };
		const json = jest.fn<Promise<FeatureConfig>, []>().mockResolvedValue( payload );
		const fetchMock = jest.spyOn( globalThis, "fetch" as const ).mockResolvedValue( {
			ok: true,
			json,
		} as unknown as Response );

		await provider.load( "user-123" );

		expect( fetchMock ).toHaveBeenCalledWith( "https://example.com/config", {
			headers: {
				"x-user-id": "user-123",
			},
		} );
		expect( json ).toHaveBeenCalled();
	} );

	test( "merges auth token and user id headers", async () => {
		const provider = new HttpConfigProvider( "https://example.com/config", "token-123" );
		const payload: FeatureConfig = { features: [] };
		const json = jest.fn<Promise<FeatureConfig>, []>().mockResolvedValue( payload );
		const fetchMock = jest.spyOn( globalThis, "fetch" as const ).mockResolvedValue( {
			ok: true,
			json,
		} as unknown as Response );

		await provider.load( "user-456" );

		expect( fetchMock ).toHaveBeenLastCalledWith( "https://example.com/config", {
			headers: {
				"Authorization": "Bearer token-123",
				"x-user-id": "user-456",
			},
		} );
	} );
} );
