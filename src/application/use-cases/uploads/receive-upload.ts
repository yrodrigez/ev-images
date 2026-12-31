import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import { accessForUpload, Image } from "../../../domain/entities/image.js";
import type { Upload } from "../../../domain/entities/upload.js";
import { conflict, invalid } from "../../../domain/errors.js";
import type {
    BlobLock,
    BlobStorage,
    Clock,
    ImageProcessor,
    InspectedImage,
    ReceivedFile,
    UnitOfWork,
    UrlSigner,
} from "../../ports/index.js";
import { lockFolder } from "../../services/destination.js";
import { assertSignedUrl } from "../../services/signed-url.js";

export interface ReceiveUploadInput {
    uploadId: string;
    expires: number;
    signature: string;
    content: Readable;
}

export class ReceiveUpload {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly blobLock: BlobLock,
        private readonly storage: BlobStorage,
        private readonly processor: ImageProcessor,
        private readonly signer: UrlSigner,
        private readonly clock: Clock
    ) {}

    async execute(input: ReceiveUploadInput): Promise<Image> {
        const { uploadId, expires, signature } = input;
        const now = this.clock.now();
        assertSignedUrl(this.signer, now, {
            purpose: "upload",
            parts: [uploadId, expires],
            expires,
            signature,
        });

        const { uploads } = this.unitOfWork.repositories;
        const upload = await uploads.claim(uploadId, now);
        if (!upload) {
            throw conflict(
                "This upload URL has already been used",
                "UPLOAD_ALREADY_USED"
            );
        }
        try {
            return await this.receive(upload, input.content);
        } catch (error) {
            await uploads.release(uploadId).catch(() => undefined);
            throw error;
        }
    }

    private async receive(upload: Upload, content: Readable): Promise<Image> {
        const file = await this.storage.receive(content, upload.byteSize);
        try {
            if (file.byteSize < upload.byteSize) {
                throw invalid(
                    "The file is smaller than declared",
                    "SIZE_MISMATCH"
                );
            }
            const inspected = await this.processor.inspect(file.path);
            return await this.blobLock.withLock(file.sha256, () =>
                this.store(upload, file, inspected)
            );
        } finally {
            await this.storage.discard(file);
        }
    }

    private async store(
        upload: Upload,
        file: ReceivedFile,
        inspected: InspectedImage
    ): Promise<Image> {
        await this.storage.store(file);
        try {
            return await this.unitOfWork.transaction(async (repositories) => {
                const folder = upload.folderId
                    ? await lockFolder(repositories, upload.folderId)
                    : null;
                const now = this.clock.now();
                const image = new Image({
                    id: randomUUID(),
                    ownerId: upload.ownerId,
                    folderId: upload.folderId,
                    name: upload.name,
                    access: accessForUpload(
                        folder,
                        upload.requestedAccess ?? undefined
                    ),
                    linkVersion: 1,
                    blob: {
                        sha256: file.sha256,
                        byteSize: file.byteSize,
                        ...inspected,
                    },
                    createdAt: now,
                    updatedAt: now,
                    deletedAt: null,
                });
                await repositories.blobs.insertIfMissing(image.blob, now);
                await repositories.images.insert(image);
                await repositories.uploads.complete(upload.id, image.id);
                return image;
            });
        } catch (error) {
            await this.removeIfUnused(file.sha256).catch(() => undefined);
            throw error;
        }
    }

    private async removeIfUnused(sha256: string): Promise<void> {
        if (!(await this.unitOfWork.repositories.blobs.exists(sha256))) {
            await this.storage.remove(sha256);
        }
    }
}
