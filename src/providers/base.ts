import type { FeatureDocument } from "../types.js";

export interface ConfigProvider {
  load(): Promise<FeatureDocument>;
}
