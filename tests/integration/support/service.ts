import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { pino } from "pino";
import sharp from "sharp";
import { inject } from "vitest";
import { createContainer } from "../../../src/container.js";
import { loadConfig } from "../../../src/infrastructure/config/config.js";

const ISSUER = "https://issuer.test/";
export const BASE_URL = "http://images.test";
export const API = "/api/v1";

export interface TestUser {
    userId: string;
    token: string;
}
export type Claims = Record<string, unknown>;

export async function startService(env: Record<string, string> = {}) {
    const adminUrl = new URL(inject("postgresUrl"));
    adminUrl.pathname = "/postgres";
    const admin = new pg.Client({ connectionString: adminUrl.href });
    await admin.connect();
    const database = `test_${randomUUID().replaceAll("-", "")}`;
    await admin.query(`CREATE DATABASE ${database} TEMPLATE template_images`);
    const databaseUrl = new URL(adminUrl);
    databaseUrl.pathname = `/${database}`;

    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "test", alg: "ES256" };
    const jwks = createServer((_, response) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify({ keys: [jwk] }));
    });
    await new Promise<void>((resolve) =>
        jwks.listen(0, "127.0.0.1", () => resolve())
    );

    const dataDir = await mkdtemp(path.join(tmpdir(), "ev-images-"));
    const clock = { current: Date.now(), now: () => new Date(clock.current) };
    const container = await createContainer(
        loadConfig({
            DATABASE_URL: databaseUrl.href,
            DATA_DIR: dataDir,
            PUBLIC_BASE_URL: BASE_URL,
            URL_SIGNING_SECRET: "x".repeat(32),
            JWKS_URL: `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/`,
            JWT_ISSUER: ISSUER,
            CORS_ORIGINS: "https://web.test",
            ...env,
        }),
        pino({ level: process.env.TEST_LOG ?? "silent" }),
        clock
    );

    const sign = (claims: Claims, issuer = ISSUER, expires = "1h") =>
        new SignJWT({
            type: "access",
            role: "authenticated",
            custom_roles: [],
            permissions: [],
            ...claims,
        })
            .setProtectedHeader({ alg: "ES256", kid: "test" })
            .setIssuer(issuer)
            .setAudience("authenticated")
            .setExpirationTime(expires)
            .sign(privateKey);

    const user = async (claims: Claims = {}): Promise<TestUser> => {
        const userId = randomUUID();
        return { userId, token: await sign({ sub: userId, ...claims }) };
    };

    const request = async (
        method: string,
        target: string,
        options: {
            as?: TestUser;
            token?: string;
            json?: unknown;
            body?: Buffer;
            headers?: Record<string, string>;
        } = {}
    ) => {
        const headers = new Headers(options.headers);
        const token = options.token ?? options.as?.token;
        if (token) headers.set("Authorization", `Bearer ${token}`);
        const url = target.startsWith("http")
            ? target
            : `${BASE_URL}${API}${target}`;
        return container.app.request(url, {
            method,
            headers,
            ...(options.json !== undefined && {
                body: JSON.stringify(options.json),
            }),
            ...(options.body && { body: new Uint8Array(options.body) }),
        });
    };

    /** Asks for a signed upload URL and sends the content to it. */
    const upload = async (
        as: TestUser,
        content: Buffer,
        fields: Record<string, unknown> = {}
    ): Promise<ImageBody> => {
        const created = await request("POST", "/uploads", {
            as,
            json: { name: "a.png", byteSize: content.length, ...fields },
        });
        if (created.status !== 201) throw new Error(await created.text());
        const { uploadUrl } = (await created.json()) as { uploadUrl: string };
        const response = await request("PUT", uploadUrl, { body: content });
        if (response.status !== 201) throw new Error(await response.text());
        return (await response.json()) as ImageBody;
    };

    const folder = async (
        as: TestUser,
        fields: Record<string, unknown>
    ): Promise<{ id: string; name: string }> => {
        const response = await request("POST", "/folders", {
            as,
            json: fields,
        });
        if (response.status !== 201) throw new Error(await response.text());
        return (await response.json()) as { id: string; name: string };
    };

    const files = async (area: "blobs" | "variants" | "tmp") =>
        (
            await readdir(path.join(dataDir, area), {
                recursive: true,
                withFileTypes: true,
            }).catch(() => [])
        )
            .filter((entry) => entry.isFile())
            .map((entry) => entry.name);

    return {
        clock,
        sign,
        user,
        creator: (claims: Claims = {}) =>
            user({ permissions: ["image.create"], ...claims }),
        manager: () => user({ permissions: ["image.management"] }),
        request,
        upload,
        folder,
        files,
        purgeExpired: container.purgeExpired,
        async stop() {
            await container.close();
            jwks.close();
            await admin.query(`DROP DATABASE ${database} WITH (FORCE)`);
            await admin.end();
            await rm(dataDir, { recursive: true, force: true });
        },
    };
}

export type Service = Awaited<ReturnType<typeof startService>>;

export interface ImageBody {
    id: string;
    name: string;
    visibility: string;
    folderId: string | null;
    allowedRoles: string[];
    publicUrl: string | null;
    mimeType: string;
    width: number;
    height: number;
}

let colour = 0;
/** A PNG that is different every time. */
export function picture(width = 100, height = 60): Promise<Buffer> {
    colour += 1;
    return sharp({
        create: {
            width,
            height,
            channels: 3,
            background: { r: colour % 256, g: colour >> 8, b: 90 },
        },
    })
        .png()
        .toBuffer();
}

export const errorCode = async (response: Response) =>
    ((await response.json()) as { code: string }).code;
