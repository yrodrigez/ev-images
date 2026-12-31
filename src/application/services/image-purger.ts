import type { Image } from "../../domain/entities/image.js";
import type { BlobLock, BlobStorage, UnitOfWork } from "../ports/index.js";

/** Deletes images for good, and their content once nobody else uses it. */
export class ImagePurger {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly blobLock: BlobLock,
        private readonly storage: BlobStorage
    ) {}

    /** Returns false when the image was restored or deleted in the meantime. */
    purge(image: Image): Promise<boolean> {
        const { sha256 } = image.blob;
        return this.blobLock.withLock(sha256, async () => {
            const { deleted, unused } = await this.unitOfWork.transaction(
                async ({ images, blobs }) => {
                    const deleted = await images.deleteTrashed(image.id);
                    const unused =
                        deleted && (await blobs.deleteIfUnused(sha256));
                    return { deleted, unused };
                }
            );
            // After the commit: a leftover file is harmless, a missing one not.
            if (unused) await this.storage.remove(sha256);
            return deleted;
        });
    }
}
