import type { BlobStorage, Clock, UnitOfWork } from "../../ports/index.js";
import type { ImagePurger } from "../../services/image-purger.js";

const HOUR = 60 * 60 * 1000;
const BATCH = 100;

/** Periodic cleaning. Safe to run in several processes at once. */
export class PurgeExpired {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly storage: BlobStorage,
        private readonly purger: ImagePurger,
        private readonly clock: Clock,
        private readonly options: { trashRetentionDays: number }
    ) {}

    async execute(): Promise<{ deletedImages: number }> {
        const { images, folders, uploads } = this.unitOfWork.repositories;
        const now = this.clock.now().getTime();
        const trashLimit = new Date(
            now - this.options.trashRetentionDays * 24 * HOUR
        );

        let deletedImages = 0;
        let batch;
        do {
            batch = await images.findTrashedBefore(trashLimit, BATCH);
            for (const image of batch) {
                if (await this.purger.purge(image)) deletedImages++;
            }
        } while (batch.length === BATCH);

        await folders.purgeDeletedBefore(trashLimit);
        await uploads.deleteExpiredBefore(new Date(now - 24 * HOUR));
        await this.storage.deleteTemporaryBefore(new Date(now - HOUR));
        return { deletedImages };
    }
}
