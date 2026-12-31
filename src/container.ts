import type { Logger } from "pino";
import type { Clock, TokenVerifier } from "./application/ports/index.js";
import { ImageDelivery } from "./application/services/image-delivery.js";
import { ImagePurger } from "./application/services/image-purger.js";
import { GetImageContent } from "./application/use-cases/delivery/get-image-content.js";
import { GetPublicImage } from "./application/use-cases/delivery/get-public-image.js";
import { GetSignedImage } from "./application/use-cases/delivery/get-signed-image.js";
import { CreateFolder } from "./application/use-cases/folders/create-folder.js";
import { DeleteFolder } from "./application/use-cases/folders/delete-folder.js";
import { ListFolders } from "./application/use-cases/folders/list-folders.js";
import { UpdateFolder } from "./application/use-cases/folders/update-folder.js";
import { GetImage } from "./application/use-cases/images/get-image.js";
import { ListImages } from "./application/use-cases/images/list-images.js";
import { TrashImage } from "./application/use-cases/images/trash-image.js";
import { UpdateImage } from "./application/use-cases/images/update-image.js";
import { DeleteForever } from "./application/use-cases/trash/delete-forever.js";
import { ListTrash } from "./application/use-cases/trash/list-trash.js";
import { PurgeExpired } from "./application/use-cases/trash/purge-expired.js";
import { RestoreImage } from "./application/use-cases/trash/restore-image.js";
import { CreateUpload } from "./application/use-cases/uploads/create-upload.js";
import { ReceiveUpload } from "./application/use-cases/uploads/receive-upload.js";
import { CreateViewUrl } from "./application/use-cases/view-urls/create-view-url.js";
import { RevokeViewUrls } from "./application/use-cases/view-urls/revoke-view-urls.js";
import type { Config } from "./infrastructure/config/config.js";
import { Postgres } from "./infrastructure/database/postgres.js";
import { createApp } from "./infrastructure/http/app.js";
import { SharpImageProcessor } from "./infrastructure/imaging/sharp-image-processor.js";
import { HmacUrlSigner } from "./infrastructure/security/hmac-url-signer.js";
import { JwksTokenVerifier } from "./infrastructure/security/jwks-token-verifier.js";
import { DiskBlobStorage } from "./infrastructure/storage/disk-blob-storage.js";

/** The only place that knows which implementation is behind each port. */
export async function createContainer(
    config: Config,
    logger: Logger,
    clock: Clock = { now: () => new Date() }
) {
    const storage = new DiskBlobStorage(config.DATA_DIR);
    await storage.initialise();
    const db = new Postgres(config.DATABASE_URL, (error) =>
        logger.error({ err: error }, "Idle database connection failed")
    );
    const processor = new SharpImageProcessor(
        config.MAX_IMAGE_PIXELS,
        config.IMAGE_CONCURRENCY
    );
    const signer = new HmacUrlSigner(config.URL_SIGNING_SECRET);
    const tokenVerifier: TokenVerifier = new JwksTokenVerifier({
        jwksUrl: config.JWKS_URL,
        issuer: config.JWT_ISSUER,
        audience: config.JWT_AUDIENCE,
    });
    const delivery = new ImageDelivery(storage, processor, {
        formats: config.IMAGE_FORMATS.map(
            (format) => `image/${format}` as const
        ),
        qualities: config.IMAGE_QUALITIES,
    });
    const purger = new ImagePurger(db, db, storage);

    const app = createApp({
        tokenVerifier,
        logger,
        publicBaseUrl: config.PUBLIC_BASE_URL,
        corsOrigins: config.CORS_ORIGINS,
        publicCacheSeconds: config.PUBLIC_CACHE_SECONDS,
        checkHealth: async () => {
            await Promise.all([db.ping(), storage.assertWritable()]);
        },
        useCases: {
            createUpload: new CreateUpload(db, signer, clock, {
                maxBytes: config.MAX_UPLOAD_BYTES,
                ttlSeconds: config.UPLOAD_URL_TTL_SECONDS,
            }),
            receiveUpload: new ReceiveUpload(
                db,
                db,
                storage,
                processor,
                signer,
                clock
            ),
            listImages: new ListImages(db),
            getImage: new GetImage(db),
            updateImage: new UpdateImage(db, clock),
            trashImage: new TrashImage(db, clock),
            getImageContent: new GetImageContent(db, delivery),
            getPublicImage: new GetPublicImage(db, delivery),
            getSignedImage: new GetSignedImage(db, signer, delivery, clock),
            createViewUrl: new CreateViewUrl(db, signer, clock),
            revokeViewUrls: new RevokeViewUrls(db, clock),
            listFolders: new ListFolders(db),
            createFolder: new CreateFolder(db, clock),
            updateFolder: new UpdateFolder(db, clock),
            deleteFolder: new DeleteFolder(db, clock),
            listTrash: new ListTrash(db),
            restoreImage: new RestoreImage(db, clock),
            deleteForever: new DeleteForever(db, purger),
        },
    });

    return {
        app,
        purgeExpired: new PurgeExpired(db, storage, purger, clock, {
            trashRetentionDays: config.TRASH_RETENTION_DAYS,
        }),
        close: () => db.close(),
    };
}
