import type { FeatureDocument, FeatureFlag } from "./types.js";

export function validateFeatureFlag(candidate: unknown): candidate is FeatureFlag {
  if (!candidate || typeof candidate !== "object") {
    return false;
  }

  const flag = candidate as FeatureFlag;

  if (typeof flag.name !== "string" || flag.name.trim().length === 0) {
    return false;
  }

  if (typeof flag.enabled !== "boolean") {
    return false;
  }

  if (flag.description !== undefined && typeof flag.description !== "string") {
    return false;
  }

  if (flag.allowlist !== undefined) {
    if (!Array.isArray(flag.allowlist)) {
      return false;
    }

    for (const entry of flag.allowlist) {
      if (typeof entry !== "string") {
        return false;
      }
    }
  }

  return true;
}

export function validateFeatureDocument(candidate: unknown): candidate is FeatureDocument {
  if (!candidate || typeof candidate !== "object") {
    return false;
  }

  const doc = candidate as FeatureDocument;

  if (!Array.isArray(doc.features)) {
    return false;
  }

  for (const flag of doc.features) {
    if (!validateFeatureFlag(flag)) {
      return false;
    }
  }

  if (doc.version !== undefined && typeof doc.version !== "string") {
    return false;
  }

  return true;
}
