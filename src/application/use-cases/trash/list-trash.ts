import type { Image } from "../../../domain/entities/image.js";
import { forbidden } from "../../../domain/errors.js";
import { canManage } from "../../../domain/policies/image-access.policy.js";
import type { Cursor } from "../../../domain/repositories/index.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { UnitOfWork } from "../../ports/index.js";
import { toPage, type Page } from "../../services/page.js";

export interface ListTrashInput {
    actor: Actor;
    ownerId?: string | undefined;
    after?: Cursor | undefined;
    limit: number;
}

export class ListTrash {
    constructor(private readonly unitOfWork: UnitOfWork) {}

    async execute(input: ListTrashInput): Promise<Page<Image>> {
        const { actor, after, limit } = input;
        const ownerId = input.ownerId ?? actor.userId;
        if (ownerId !== actor.userId && !canManage(actor)) {
            throw forbidden("You can only see your own trash");
        }
        const rows = await this.unitOfWork.repositories.images.list({
            ownerId,
            trashed: true,
            after,
            limit: limit + 1,
        });
        return toPage(rows, limit);
    }
}
