import type { FeatureFlag } from "./types.js";

export function evaluateFeature(feature: FeatureFlag | undefined, userId?: string): boolean {
  if (!feature || !feature.enabled) {
    return false;
  }

  if (feature.allowlist && feature.allowlist.length > 0) {
    if (!userId) {
      return false;
    }

    return feature.allowlist.includes(userId);
  }

  return true;
}
