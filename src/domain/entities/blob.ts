export const IMAGE_MIME_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/avif",
    "image/gif",
] as const;
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

/** Unique content, shared by every image that was uploaded with it. */
export interface Blob {
    readonly sha256: string;
    readonly mimeType: ImageMimeType;
    readonly byteSize: number;
    readonly width: number;
    readonly height: number;
    readonly isAnimated: boolean;
}
