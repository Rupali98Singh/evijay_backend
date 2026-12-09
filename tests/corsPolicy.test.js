import test from "node:test";
import assert from "node:assert/strict";
import { isOriginAllowed, parseAllowedOrigins } from "../utils/corsPolicy.js";
import { validateProductionConfig } from "../utils/productionConfig.js";

test("CORS accepts only configured origins in production", () => {
  const origins = parseAllowedOrigins("https://ads.example.com/, https://client.example.com");

  assert.equal(isOriginAllowed("https://ads.example.com", origins, true), true);
  assert.equal(isOriginAllowed("https://evilads.example.com", origins, true), false);
  assert.equal(isOriginAllowed("http://localhost:5173", origins, true), false);
  assert.equal(isOriginAllowed(undefined, origins, true), true);
});

test("local development origins are allowed only outside production", () => {
  const origins = parseAllowedOrigins("");

  assert.equal(isOriginAllowed("http://localhost:5173", origins, false), true);
  assert.equal(isOriginAllowed("http://localhost:5173", origins, true), false);
});

test("production config requires distinct access and refresh secrets", () => {
  assert.throws(
    () => validateProductionConfig({
      NODE_ENV: "production",
      MONGO_URI: "mongodb://example",
      JWT_SECRET: "same-secret",
      JWT_REFRESH_SECRET: "same-secret",
      CORS_ORIGINS: "https://ads.example.com",
    }),
    /JWT_REFRESH_SECRET must be different/
  );
  assert.throws(
    () => validateProductionConfig({ NODE_ENV: "production" }),
    /MONGO_URI, JWT_SECRET, JWT_REFRESH_SECRET, CORS_ORIGINS/
  );
  assert.doesNotThrow(() => validateProductionConfig({ NODE_ENV: "development" }));
});
