import { open } from "node:fs/promises";
import pLimit from "p-limit";
import sharp, { type Sharp } from "sharp";
import type {
    ImageProcessor,
    InspectedImage,
    RenderOptions,
} from "../../application/ports/index.js";
import type { ImageMimeType } from "../../domain/entities/blob.js";
import { DomainError, tooLarge, unsupportedType } from "../../domain/errors.js";
import { sniffMimeType } from "./sniff-mime-type.js";

// Files are deleted and renamed underneath, so sharp must not keep them open.
sharp.cache(false);

const unreadable = () =>
    unsupportedType("The file is not a valid JPEG, PNG, WebP, AVIF or GIF");

export class SharpImageProcessor implements ImageProcessor {
    private readonly limit: ReturnType<typeof pLimit>;

    constructor(
        private readonly maxPixels: number,
        concurrency: number
    ) {
        this.limit = pLimit(concurrency);
    }

    inspect(path: string): Promise<InspectedImage> {
        return this.limit(async () => {
            // Checked before decoding, so that no other decoder (SVG, PDF…)
            // ever receives an untrusted file.
            const mimeType = sniffMimeType(await readHeader(path));
            if (!mimeType) throw unreadable();
            try {
                const metadata = await this.open(path).metadata();
                const { width, height } = metadata.autoOrient;
                if (width * height > this.maxPixels) {
                    throw tooLarge("The image has too many pixels");
                }
                // The header may be fine and the rest truncated or corrupt.
                await this.open(path).resize(16).raw().toBuffer();
                return {
                    mimeType,
                    width,
                    height,
                    isAnimated: (metadata.pages ?? 1) > 1,
                };
            } catch (error) {
                if (error instanceof DomainError) throw error;
                throw unreadable();
            }
        });
    }

    render(path: string, options: RenderOptions): Promise<Buffer> {
        return this.limit(() =>
            encode(
                this.open(path)
                    .autoOrient()
                    .resize({ width: options.width, withoutEnlargement: true }),
                options.mimeType,
                options.quality
            ).toBuffer()
        );
    }

    private open(path: string): Sharp {
        return sharp(path, {
            limitInputPixels: this.maxPixels,
            failOn: "error",
        });
    }
}

function encode(image: Sharp, mimeType: ImageMimeType, quality: number): Sharp {
    switch (mimeType) {
        case "image/avif":
            // AVIF looks like JPEG or WebP at a lower number. Next does the same.
            return image.avif({
                quality: Math.max(quality - 20, 1),
                effort: 3,
            });
        case "image/webp":
            return image.webp({ quality });
        case "image/jpeg":
            return image.jpeg({ quality, mozjpeg: true });
        case "image/png":
            return image.png();
        case "image/gif":
            return image.gif();
    }
}

async function readHeader(path: string): Promise<Buffer> {
    const file = await open(path);
    try {
        const { buffer, bytesRead } = await file.read(
            Buffer.alloc(64),
            0,
            64,
            0
        );
        return buffer.subarray(0, bytesRead);
    } finally {
        await file.close();
    }
}
