import type { FeatureDocument } from "../types.js";
import type { ConfigProvider } from "./base.js";

export class MemoryConfigProvider implements ConfigProvider {
  constructor(private document: FeatureDocument) {}

  async load(): Promise<FeatureDocument> {
    return this.document;
  }

  update(document: FeatureDocument) {
    this.document = document;
  }
}
