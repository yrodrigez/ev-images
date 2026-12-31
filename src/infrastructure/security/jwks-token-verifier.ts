import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { z } from "zod";
import type { TokenVerifier } from "../../application/ports/index.js";
import { DomainError, forbidden, unauthorized } from "../../domain/errors.js";
import type { Actor } from "../../domain/value-objects/actor.js";

/** Claims written by everlasting-vendetta-api in its access tokens. */
const claimsSchema = z.object({
    sub: z.string().min(1),
    type: z.literal("access"),
    role: z.literal("authenticated"),
    custom_roles: z.array(z.string()).default([]),
    permissions: z.array(z.string()).default([]),
    isAdmin: z.boolean().default(false),
    isTemporal: z.boolean().default(false),
    isBanned: z.boolean().default(false),
});

export interface JwksOptions {
    jwksUrl: string;
    issuer: string;
    audience: string;
}

/** jose reports an unreachable or broken JWKS with these, not as a bad token. */
const isJwksFailure = (error: unknown) =>
    !(error instanceof errors.JOSEError) ||
    error.code === "ERR_JOSE_GENERIC" ||
    error.code === "ERR_JWKS_TIMEOUT" ||
    error.code === "ERR_JWKS_INVALID";

export class JwksTokenVerifier implements TokenVerifier {
    private readonly keys: ReturnType<typeof createRemoteJWKSet>;

    constructor(private readonly options: JwksOptions) {
        this.keys = createRemoteJWKSet(new URL(options.jwksUrl));
    }

    async verify(token: string): Promise<Actor> {
        const claims = claimsSchema.safeParse(
            await this.verifySignature(token)
        );
        if (!claims.success) throw unauthorized("Invalid or expired token");
        if (claims.data.isBanned) {
            throw forbidden("This account is banned", "BANNED");
        }
        return {
            userId: claims.data.sub,
            roles: claims.data.custom_roles,
            permissions: claims.data.permissions,
            isAdmin: claims.data.isAdmin,
            isTemporal: claims.data.isTemporal,
        };
    }

    private async verifySignature(token: string): Promise<unknown> {
        try {
            const { payload } = await jwtVerify(token, this.keys, {
                algorithms: ["ES256"],
                issuer: this.options.issuer,
                audience: this.options.audience,
                requiredClaims: ["exp", "sub"],
                clockTolerance: 5,
            });
            return payload;
        } catch (error) {
            if (isJwksFailure(error)) {
                throw new DomainError(
                    "unavailable",
                    "AUTH_UNAVAILABLE",
                    "Tokens cannot be verified right now",
                    { cause: error }
                );
            }
            throw unauthorized("Invalid or expired token");
        }
    }
}
