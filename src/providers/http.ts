import type { FeatureDocument } from "../types.js";
import type { ConfigProvider } from "./base.js";

export class HttpConfigProvider implements ConfigProvider {
  constructor(private readonly endpoint: string, private readonly authToken?: string) {}

  async load(): Promise<FeatureDocument> {
    const response = await fetch(this.endpoint, {
      headers: this.authToken
        ? {
            Authorization: `Bearer ${this.authToken}`
          }
        : undefined
    });

    if (!response.ok) {
      throw new Error(`Failed to load feature config: ${response.status}`);
    }

    return (await response.json()) as FeatureDocument;
  }
}
