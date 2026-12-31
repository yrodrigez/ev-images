import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env.js";
import { parse, parseId, variantFields } from "../schemas.js";
import { acceptedFormats, sendImage } from "../send-image.js";
import type { UseCases } from "../use-cases.js";

const publicQuery = z.object(variantFields);
const signedQuery = z.object({
    ...variantFields,
    exp: z.coerce.number().int(),
    v: z.coerce.number().int(),
    sig: z.string(),
});

/** Routes without a token: public images and signed view URLs. */
export function deliveryRoutes(useCases: UseCases, cacheSeconds: number) {
    const routes = new Hono<AppEnv>();

    routes.get("/public/images/:id", async (c) => {
        const { w, q } = parse(publicQuery, c.req.query());
        const delivery = await useCases.getPublicImage.execute(parseId(c), {
            width: w,
            quality: q,
            accepts: acceptedFormats(c),
        });
        return sendImage(c, delivery, `public, max-age=${cacheSeconds}`);
    });

    routes.get("/signed/images/:id", async (c) => {
        const { w, q, exp, v, sig } = parse(signedQuery, c.req.query());
        const delivery = await useCases.getSignedImage.execute({
            imageId: parseId(c),
            version: v,
            expires: exp,
            signature: sig,
            variant: { width: w, quality: q, accepts: acceptedFormats(c) },
        });
        return sendImage(c, delivery, "private, no-store");
    });

    return routes;
}
