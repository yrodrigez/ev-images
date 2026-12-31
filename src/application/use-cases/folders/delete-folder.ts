import { conflict } from "../../../domain/errors.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { Clock, UnitOfWork } from "../../ports/index.js";
import { lockFolder } from "../../services/destination.js";
import { assertCanOrganise } from "../../services/folder-rules.js";

export class DeleteFolder {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly clock: Clock
    ) {}

    execute(
        actor: Actor,
        folderId: string,
        { recursive }: { recursive: boolean }
    ): Promise<void> {
        return this.unitOfWork.transaction(async (repositories) => {
            const { folders, images } = repositories;
            const folder = await lockFolder(repositories, folderId);
            assertCanOrganise(actor, folder);

            const ids = await folders.findSubtreeIds(folderId);
            const isEmpty =
                ids.length === 1 && !(await images.existsInFolders(ids));
            if (!isEmpty && !recursive) {
                throw conflict(
                    "The folder is not empty. Use recursive=true to move everything to the trash",
                    "FOLDER_NOT_EMPTY"
                );
            }
            const now = this.clock.now();
            await images.trashInFolders(ids, now);
            await folders.markDeleted(ids, now);
        });
    }
}
