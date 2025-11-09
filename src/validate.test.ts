import { validateFeatureDocument, validateFeatureFlag } from "./validate.js";

describe("validateFeatureFlag", () => {
  test("accepts minimal valid flag", () => {
    expect(validateFeatureFlag({ name: "flag", enabled: true })).toBe(true);
  });

  test("rejects invalid allowlist entries", () => {
    expect(
      validateFeatureFlag({ name: "flag", enabled: true, allowlist: ["ok", 42 as unknown as string] })
    ).toBe(false);
  });
});

describe("validateFeatureDocument", () => {
  test("rejects non-array features", () => {
    expect(validateFeatureDocument({ features: "nope" })).toBe(false);
  });

  test("rejects document with invalid flag", () => {
    expect(validateFeatureDocument({ features: [{ name: 123, enabled: true }] })).toBe(false);
  });

  test("accepts valid document", () => {
    expect(
      validateFeatureDocument({
        version: "v1",
        features: [
          { name: "flag", enabled: false }
        ]
      })
    ).toBe(true);
  });
});
