import { expect, it } from "vitest";
import { loadConfig } from "../../../src/infrastructure/config/config.js";

const required = {
    DATABASE_URL: "postgres://localhost/db",
    PUBLIC_BASE_URL: "https://images.test/",
    URL_SIGNING_SECRET: "x".repeat(32),
    JWKS_URL: "https://api.test/jwks.json",
    JWT_ISSUER: "https://api.test/",
};

it("fills in defaults, also for empty variables", () => {
    expect(loadConfig({ ...required, IMAGE_FORMATS: "" })).toMatchObject({
        PORT: 3000,
        PUBLIC_BASE_URL: "https://images.test",
        IMAGE_FORMATS: ["avif", "webp"],
        IMAGE_QUALITIES: [75],
        CORS_ORIGINS: [],
        TRASH_RETENTION_DAYS: 30,
    });
});
it("names the variables that are wrong", () => {
    expect(() =>
        loadConfig({ ...required, URL_SIGNING_SECRET: "short", JWKS_URL: "" })
    ).toThrow(
        /URL_SIGNING_SECRET[\s\S]*JWKS_URL|JWKS_URL[\s\S]*URL_SIGNING_SECRET/
    );
});
