import type { Readable } from "node:stream";
import type { ImageMimeType } from "../../domain/entities/blob.js";
import type { Repositories } from "../../domain/repositories/index.js";
import type { Actor } from "../../domain/value-objects/actor.js";

export interface Clock {
    now(): Date;
}

export interface TokenVerifier {
    /** Rejects with a DomainError when the token cannot be trusted. */
    verify(token: string): Promise<Actor>;
}

export interface UnitOfWork {
    /** For independent reads and single writes. */
    readonly repositories: Repositories;
    transaction<T>(
        work: (repositories: Repositories) => Promise<T>
    ): Promise<T>;
}

export interface BlobLock {
    /**
     * Runs the work while nobody else, in any process, adds or removes this
     * content. It outlives the transactions inside, so it also covers the disk.
     */
    withLock<T>(sha256: string, work: () => Promise<T>): Promise<T>;
}

export interface ReceivedFile {
    readonly path: string;
    readonly sha256: string;
    readonly byteSize: number;
}

export interface StoredFile {
    readonly byteSize: number;
    open(): Readable;
}

export interface BlobStorage {
    /** Saves a stream to a temporary file, stopping once it exceeds the limit. */
    receive(stream: Readable, maxBytes: number): Promise<ReceivedFile>;
    /** Deletes a temporary file, if it is still there. */
    discard(file: ReceivedFile): Promise<void>;
    /** Turns a temporary file into the content of its hash, if it is new. */
    store(file: ReceivedFile): Promise<void>;
    pathOf(sha256: string): string;
    openBlob(sha256: string): Promise<StoredFile | null>;
    openVariant(sha256: string, key: string): Promise<StoredFile | null>;
    saveVariant(sha256: string, key: string, content: Buffer): Promise<void>;
    /** Deletes the content and all its variants. */
    remove(sha256: string): Promise<void>;
    deleteTemporaryBefore(date: Date): Promise<void>;
    assertWritable(): Promise<void>;
}

export interface InspectedImage {
    readonly mimeType: ImageMimeType;
    readonly width: number;
    readonly height: number;
    readonly isAnimated: boolean;
}

export interface RenderOptions {
    readonly mimeType: ImageMimeType;
    readonly width: number;
    readonly quality: number;
}

export interface ImageProcessor {
    /** Identifies a file by its content and proves that it can be decoded. */
    inspect(path: string): Promise<InspectedImage>;
    /** Never enlarges, applies the orientation and drops all metadata. */
    render(path: string, options: RenderOptions): Promise<Buffer>;
}

export type SignaturePurpose = "upload" | "view";

export interface UrlSigner {
    sign(
        purpose: SignaturePurpose,
        parts: readonly (string | number)[]
    ): string;
    verify(
        purpose: SignaturePurpose,
        parts: readonly (string | number)[],
        signature: string
    ): boolean;
}
