import type { Blob } from "../entities/blob.js";
import type { Folder } from "../entities/folder.js";
import type { Image } from "../entities/image.js";
import type { Upload } from "../entities/upload.js";

export interface Cursor {
    readonly createdAt: Date;
    readonly id: string;
}

export interface ImageQuery {
    /** Omit to include images of every owner. */
    readonly ownerId?: string;
    /** Undefined: any folder. Null: the top level of the owner's folders. */
    readonly folderId?: string | null;
    readonly trashed: boolean;
    readonly after?: Cursor | undefined;
    readonly limit: number;
}

export interface ImageRepository {
    findById(id: string): Promise<Image | null>;
    /** Same as findById, holding the image until the transaction ends. */
    findByIdForUpdate(id: string): Promise<Image | null>;
    list(query: ImageQuery): Promise<Image[]>;
    insert(image: Image): Promise<void>;
    update(image: Image): Promise<void>;
    existsInFolders(folderIds: readonly string[]): Promise<boolean>;
    trashInFolders(folderIds: readonly string[], now: Date): Promise<void>;
    findTrashedBefore(date: Date, limit: number): Promise<Image[]>;
    /** Removes the image if it is still in the trash. */
    deleteTrashed(id: string): Promise<boolean>;
}

export interface BlobRepository {
    insertIfMissing(blob: Blob, now: Date): Promise<void>;
    exists(sha256: string): Promise<boolean>;
    /** Removes the blob unless an image still uses it. */
    deleteIfUnused(sha256: string): Promise<boolean>;
}

export interface FolderRepository {
    /** Serialises changes to the tree of one owner (null: the public one). */
    lockTree(ownerId: string | null): Promise<void>;
    /** Includes folders that were deleted. */
    findById(id: string): Promise<Folder | null>;
    listChildren(parentId: string): Promise<Folder[]>;
    listTopLevel(ownerId: string): Promise<Folder[]>;
    findSibling(
        ownerId: string | null,
        parentId: string | null,
        name: string
    ): Promise<Folder | null>;
    /** The folder and everything below it that is not deleted. */
    findSubtreeIds(id: string): Promise<string[]>;
    /** From the top level down to the folder itself, deleted or not. */
    findPath(id: string): Promise<Folder[]>;
    insert(folder: Folder): Promise<void>;
    update(folder: Folder): Promise<void>;
    markDeleted(ids: readonly string[], now: Date): Promise<void>;
    /** Forgets deleted folders that no image needs to be restored. */
    purgeDeletedBefore(date: Date): Promise<void>;
}

export interface UploadRepository {
    insert(upload: Upload): Promise<void>;
    /** Reserves a pending upload, so that its URL cannot be used twice. */
    claim(id: string, now: Date): Promise<Upload | null>;
    /** Lets the URL be tried again after a failure. */
    release(id: string): Promise<void>;
    complete(id: string, imageId: string): Promise<void>;
    deleteExpiredBefore(date: Date): Promise<void>;
}

export interface Repositories {
    readonly images: ImageRepository;
    readonly blobs: BlobRepository;
    readonly folders: FolderRepository;
    readonly uploads: UploadRepository;
}
