import { randomUUID } from "node:crypto";
import { accessForUpload } from "../../../domain/entities/image.js";
import type { Upload } from "../../../domain/entities/upload.js";
import {
    folderNotFound,
    forbidden,
    invalid,
    tooLarge,
} from "../../../domain/errors.js";
import { canCreate } from "../../../domain/policies/image-access.policy.js";
import {
    createAccessRule,
    isEmptyPatch,
    type AccessPatch,
} from "../../../domain/value-objects/access-rule.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import { parseName } from "../../../domain/value-objects/name.js";
import type { Clock, UnitOfWork, UrlSigner } from "../../ports/index.js";
import { accepts } from "../../services/destination.js";

export interface CreateUploadInput {
    actor: Actor;
    name: string;
    byteSize: number;
    folderId: string | null;
    access: AccessPatch;
}

export interface SignedUpload {
    id: string;
    expiresAt: Date;
    signature: string;
}

export class CreateUpload {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly signer: UrlSigner,
        private readonly clock: Clock,
        private readonly options: { maxBytes: number; ttlSeconds: number }
    ) {}

    async execute(input: CreateUploadInput): Promise<SignedUpload> {
        const { actor, folderId } = input;
        if (!canCreate(actor)) {
            throw forbidden("You are not allowed to upload images");
        }
        if (input.byteSize > this.options.maxBytes) {
            throw tooLarge(
                `Images cannot exceed ${this.options.maxBytes} bytes`
            );
        }
        const { folders, uploads } = this.unitOfWork.repositories;
        const folder = folderId ? await folders.findById(folderId) : null;
        if (
            folderId &&
            (!folder || folder.deletedAt || !accepts(folder, actor.userId))
        ) {
            throw folderNotFound();
        }

        const requestedAccess = parseRequestedAccess(input.access);
        // Fails now, rather than after sending the whole file.
        accessForUpload(folder, requestedAccess ?? undefined);

        const now = this.clock.now();
        // Whole seconds, because that is what the URL carries.
        const expires =
            Math.floor(now.getTime() / 1000) + this.options.ttlSeconds;
        const upload: Upload = {
            id: randomUUID(),
            ownerId: actor.userId,
            folderId,
            name: parseName(input.name),
            byteSize: input.byteSize,
            requestedAccess,
            createdAt: now,
            expiresAt: new Date(expires * 1000),
        };
        await uploads.insert(upload);
        return {
            id: upload.id,
            expiresAt: upload.expiresAt,
            signature: this.signer.sign("upload", [upload.id, expires]),
        };
    }
}

function parseRequestedAccess(patch: AccessPatch) {
    if (isEmptyPatch(patch)) return null;
    if (!patch.visibility) {
        throw invalid("Listing users or roles requires a visibility");
    }
    return createAccessRule(patch.visibility, patch.userIds, patch.roles);
}
