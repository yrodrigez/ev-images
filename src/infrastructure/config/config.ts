import { z } from "zod";

const list = (fallback: string) =>
    z
        .string()
        .default(fallback)
        .transform((value) =>
            value
                .split(",")
                .map((item) => item.trim())
                .filter(Boolean)
        );
const positive = (fallback: number) =>
    z.coerce.number().int().positive().default(fallback);
const httpUrl = z.url({ protocol: /^https?$/ });

const schema = z.object({
    PORT: positive(3000),
    LOG_LEVEL: z
        .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
        .default("info"),
    DATABASE_URL: z.string().min(1),
    DATA_DIR: z.string().min(1).default("/data"),
    PUBLIC_BASE_URL: httpUrl.transform((url) => url.replace(/\/+$/, "")),
    CORS_ORIGINS: list(""),
    URL_SIGNING_SECRET: z.string().min(32),
    JWKS_URL: httpUrl,
    JWT_ISSUER: z.string().min(1),
    JWT_AUDIENCE: z.string().min(1).default("authenticated"),
    MAX_UPLOAD_BYTES: positive(10 * 1024 * 1024),
    MAX_IMAGE_PIXELS: positive(50_000_000),
    UPLOAD_URL_TTL_SECONDS: positive(600),
    PUBLIC_CACHE_SECONDS: z.coerce.number().int().min(0).default(3600),
    TRASH_RETENTION_DAYS: positive(30),
    IMAGE_FORMATS: list("avif,webp").pipe(z.array(z.enum(["avif", "webp"]))),
    IMAGE_QUALITIES: list("75").pipe(
        z.array(z.coerce.number<string>().int().min(1).max(100)).min(1)
    ),
    IMAGE_CONCURRENCY: positive(2),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined>): Config {
    // Docker Compose passes unset variables as empty strings.
    const present = Object.fromEntries(
        Object.entries(env).filter(([, value]) => value !== "")
    );
    const result = schema.safeParse(present);
    if (!result.success) {
        throw new Error(
            `Invalid configuration:\n${z.prettifyError(result.error)}`
        );
    }
    return result.data;
}
