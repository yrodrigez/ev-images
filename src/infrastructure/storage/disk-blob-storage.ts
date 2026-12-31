import { createHash, randomUUID } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
    access,
    mkdir,
    open,
    readdir,
    rename,
    rm,
    stat,
} from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import type {
    BlobStorage,
    ReceivedFile,
    StoredFile,
} from "../../application/ports/index.js";
import { tooLarge } from "../../domain/errors.js";

const isMissing = (error: unknown) =>
    (error as NodeJS.ErrnoException).code === "ENOENT";

/**
 * blobs/ab/cd/<sha256>            original content
 * variants/ab/cd/<sha256>/<key>   generated renditions
 * tmp/                            files being written, renamed once complete
 */
export class DiskBlobStorage implements BlobStorage {
    private readonly temporary: string;

    constructor(private readonly root: string) {
        this.temporary = path.join(root, "tmp");
    }

    async initialise(): Promise<void> {
        await mkdir(this.temporary, { recursive: true });
    }

    pathOf(sha256: string): string {
        return this.locate("blobs", sha256);
    }

    private locate(area: "blobs" | "variants", sha256: string): string {
        if (!/^[0-9a-f]{64}$/.test(sha256)) {
            throw new Error("Invalid content hash");
        }
        return path.join(
            this.root,
            area,
            sha256.slice(0, 2),
            sha256.slice(2, 4),
            sha256
        );
    }

    async receive(stream: Readable, maxBytes: number): Promise<ReceivedFile> {
        const target = path.join(this.temporary, randomUUID());
        const hash = createHash("sha256");
        let byteSize = 0;
        const file = await open(target, "wx");
        try {
            for await (const chunk of stream as AsyncIterable<Buffer>) {
                byteSize += chunk.length;
                if (byteSize > maxBytes) {
                    throw tooLarge("The file is larger than declared");
                }
                hash.update(chunk);
                await file.appendFile(chunk);
            }
            await file.sync();
        } catch (error) {
            await file.close();
            await rm(target, { force: true });
            throw error;
        }
        await file.close();
        return { path: target, byteSize, sha256: hash.digest("hex") };
    }

    async discard(file: ReceivedFile): Promise<void> {
        await rm(file.path, { force: true });
    }

    async store(file: ReceivedFile): Promise<void> {
        const target = this.pathOf(file.sha256);
        const existing = await this.findFile(target);
        if (existing?.byteSize === file.byteSize) return;
        await mkdir(path.dirname(target), { recursive: true });
        await rename(file.path, target);
    }

    openBlob(sha256: string): Promise<StoredFile | null> {
        return this.findFile(this.pathOf(sha256));
    }

    openVariant(sha256: string, key: string): Promise<StoredFile | null> {
        return this.findFile(path.join(this.locate("variants", sha256), key));
    }

    async saveVariant(
        sha256: string,
        key: string,
        content: Buffer
    ): Promise<void> {
        const directory = this.locate("variants", sha256);
        const draft = path.join(this.temporary, randomUUID());
        const file = await open(draft, "wx");
        try {
            await file.writeFile(content);
        } finally {
            await file.close();
        }
        await mkdir(directory, { recursive: true });
        await rename(draft, path.join(directory, key));
        // The image may have been deleted for good while this was rendering.
        if (!(await this.openBlob(sha256))) {
            await rm(directory, { recursive: true, force: true });
        }
    }

    async remove(sha256: string): Promise<void> {
        await rm(this.pathOf(sha256), { force: true });
        await rm(this.locate("variants", sha256), {
            recursive: true,
            force: true,
        });
    }

    async deleteTemporaryBefore(date: Date): Promise<void> {
        for (const name of await readdir(this.temporary)) {
            const file = path.join(this.temporary, name);
            const info = await stat(file).catch(() => null);
            if (info && info.mtime < date) await rm(file, { force: true });
        }
    }

    async assertWritable(): Promise<void> {
        await access(this.temporary, constants.W_OK);
    }

    private async findFile(target: string): Promise<StoredFile | null> {
        try {
            const { size } = await stat(target);
            return {
                byteSize: size,
                open: () => createReadStream(target),
            };
        } catch (error) {
            if (isMissing(error)) return null;
            throw error;
        }
    }
}
