import { readFile } from "node:fs/promises";
import type { FeatureDocument } from "../types.js";
import type { ConfigProvider } from "./base.js";

export class FileConfigProvider implements ConfigProvider {
  constructor(private readonly path: string) {}

  async load(): Promise<FeatureDocument> {
    const raw = await readFile(this.path, "utf8");
    return JSON.parse(raw) as FeatureDocument;
  }
}
