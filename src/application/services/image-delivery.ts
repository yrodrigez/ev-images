import type { ImageMimeType } from "../../domain/entities/blob.js";
import type { Image } from "../../domain/entities/image.js";
import { imageNotFound, invalid } from "../../domain/errors.js";
import type {
    BlobStorage,
    ImageProcessor,
    StoredFile,
} from "../ports/index.js";

/** The widths next/image asks for with its default configuration. */
export const VARIANT_WIDTHS: readonly number[] = [
    32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840,
];
const MAX_WIDTH = 3840;

export interface VariantRequest {
    readonly width?: number | undefined;
    readonly quality?: number | undefined;
    /** Formats the client says it can show. */
    readonly accepts: readonly ImageMimeType[];
}

export interface Delivery {
    readonly mimeType: ImageMimeType;
    readonly etag: string;
    load(): Promise<StoredFile>;
}

export interface DeliveryOptions {
    /** Preferred output formats, best first. */
    readonly formats: readonly ImageMimeType[];
    /** Accepted qualities; the first one is the default. */
    readonly qualities: readonly number[];
}

export class ImageDelivery {
    private readonly rendering = new Map<string, Promise<void>>();

    constructor(
        private readonly storage: BlobStorage,
        private readonly processor: ImageProcessor,
        private readonly options: DeliveryOptions
    ) {}

    /** The exact file that was uploaded, metadata included. */
    original({ id, blob }: Image): Delivery {
        return {
            mimeType: blob.mimeType,
            etag: `"${id}-${blob.sha256.slice(0, 16)}"`,
            load: async () => found(await this.storage.openBlob(blob.sha256)),
        };
    }

    /**
     * Only a fixed set of widths and qualities exists. Otherwise anyone could
     * fill the disk by asking for every possible combination.
     */
    variant(image: Image, request: VariantRequest): Delivery {
        const { blob } = image;
        const quality = request.quality ?? this.options.qualities[0]!;
        if (!this.options.qualities.includes(quality)) {
            throw invalid(
                `q must be one of: ${this.options.qualities.join(", ")}`
            );
        }
        if (
            request.width !== undefined &&
            !VARIANT_WIDTHS.includes(request.width)
        ) {
            throw invalid(`w must be one of: ${VARIANT_WIDTHS.join(", ")}`);
        }
        if (blob.isAnimated) return this.original(image);

        const mimeType =
            this.options.formats.find((format) =>
                request.accepts.includes(format)
            ) ?? stillFormat(blob.mimeType);
        // Images are never enlarged, so larger widths share one file.
        const width = Math.min(
            request.width ?? MAX_WIDTH,
            blob.width,
            MAX_WIDTH
        );
        const key = `${width}-${quality}.${mimeType.replace("image/", "")}`;
        return {
            mimeType,
            etag: `"${image.id}-${blob.sha256.slice(0, 16)}-${key}"`,
            load: () =>
                this.loadVariant(blob.sha256, key, {
                    mimeType,
                    width,
                    quality,
                }),
        };
    }

    private async loadVariant(
        sha256: string,
        key: string,
        options: { mimeType: ImageMimeType; width: number; quality: number }
    ): Promise<StoredFile> {
        const cached = await this.storage.openVariant(sha256, key);
        if (cached) return cached;

        // Simultaneous requests for the same variant wait for a single render.
        const id = `${sha256}/${key}`;
        let render = this.rendering.get(id);
        if (!render) {
            render = this.render(sha256, key, options).finally(() =>
                this.rendering.delete(id)
            );
            this.rendering.set(id, render);
        }
        await render;
        return found(await this.storage.openVariant(sha256, key));
    }

    private async render(
        sha256: string,
        key: string,
        options: { mimeType: ImageMimeType; width: number; quality: number }
    ): Promise<void> {
        found(await this.storage.openBlob(sha256));
        const content = await this.processor.render(
            this.storage.pathOf(sha256),
            options
        );
        await this.storage.saveVariant(sha256, key, content);
    }
}

/** A still GIF gains nothing from its format; PNG keeps every colour. */
const stillFormat = (mimeType: ImageMimeType): ImageMimeType =>
    mimeType === "image/gif" ? "image/png" : mimeType;

function found(file: StoredFile | null): StoredFile {
    if (!file) throw imageNotFound();
    return file;
}
