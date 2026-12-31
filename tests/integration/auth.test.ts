import { SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { errorCode, startService, type Service } from "./support/service.js";

let service: Service;
beforeAll(async () => {
    service = await startService();
});
afterAll(() => service.stop());

const status = async (token: string) =>
    (await service.request("GET", "/images", { token })).status;

describe("access tokens", () => {
    it("are accepted when signed by the API", async () => {
        expect(await status(await service.sign({ sub: "ana" }))).toBe(200);
    });

    it("are required", async () => {
        const response = await service.request("GET", "/images");
        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
            error: true,
            message: "Authentication required",
            code: "UNAUTHORIZED",
            request_id: response.headers.get("X-Request-ID"),
        });
    });

    it("are rejected when they cannot be trusted", async () => {
        const secret = new TextEncoder().encode("x".repeat(32));
        const symmetric = await new SignJWT({
            type: "access",
            role: "authenticated",
        })
            .setProtectedHeader({ alg: "HS256", kid: "test" })
            .setSubject("ana")
            .setIssuer("https://issuer.test/")
            .setAudience("authenticated")
            .setExpirationTime("1h")
            .sign(secret);
        const bad = {
            garbage: "abc",
            symmetric,
            expired: await service.sign({ sub: "ana" }, undefined, "-1h"),
            "other issuer": await service.sign({ sub: "ana" }, "https://evil/"),
            refresh: await service.sign({ sub: "ana", type: "refresh" }),
            anonymous: await service.sign({ sub: "ana", role: "anon" }),
            "without subject": await service.sign({}),
        };
        for (const [name, token] of Object.entries(bad)) {
            expect(await status(token), name).toBe(401);
        }
    });

    it("do not help banned accounts", async () => {
        const as = await service.creator({ isBanned: true });
        const response = await service.request("GET", "/images", { as });
        expect(response.status).toBe(403);
        expect(await errorCode(response)).toBe("BANNED");
    });
});

it("reports an unreachable JWKS as our problem, not as a bad token", async () => {
    const offline = await startService({ JWKS_URL: "http://127.0.0.1:1/" });
    const response = await offline.request("GET", "/images", {
        token: await offline.sign({ sub: "ana" }),
    });
    expect(response.status).toBe(503);
    await offline.stop();
});

describe("http basics", () => {
    it("reports its health", async () => {
        const response = await service.request("GET", "/health");
        expect(await response.json()).toEqual({ status: "ok" });
    });
    it("answers in the same format for unknown routes and bad input", async () => {
        const as = await service.creator();
        const missing = await service.request("GET", "/nothing");
        expect(missing.status).toBe(404);
        expect(await errorCode(missing)).toBe("ROUTE_NOT_FOUND");
        const invalid = await service.request("GET", "/images/abc", { as });
        expect(invalid.status).toBe(400);
        const json = await service.request("POST", "/folders", {
            as,
            body: Buffer.from("{"),
        });
        expect(json.status).toBe(400);
    });
    it("lets only the configured origins call it from a browser", async () => {
        const preflight = async (origin: string) =>
            (
                await service.request("OPTIONS", "/uploads", {
                    headers: {
                        Origin: origin,
                        "Access-Control-Request-Method": "PUT",
                    },
                })
            ).headers.get("Access-Control-Allow-Origin");
        expect(await preflight("https://web.test")).toBe("https://web.test");
        expect(await preflight("https://evil.test")).toBeNull();
    });
});
