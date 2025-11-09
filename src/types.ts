export type FeatureFlag = {
  name: string;
  enabled: boolean;
  description?: string;
  allowlist?: string[];
};

export type FeatureDocument = {
  features: FeatureFlag[];
  version?: string;
};

export type DebugSnapshot = {
  loadedAt: number | null;
  ttlMs: number;
  featureCount: number;
  version?: string;
  lastError?: string;
  lastErrorAt?: number;
};
