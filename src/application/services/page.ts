import type { Cursor } from "../../domain/repositories/index.js";

export interface Page<T> {
    items: T[];
    next: Cursor | null;
}

/** Expects one item more than the limit, which reveals if there is a next page. */
export function toPage<T extends Cursor>(rows: T[], limit: number): Page<T> {
    const items = rows.slice(0, limit);
    const last = items.at(-1);
    const next =
        rows.length > limit && last
            ? { createdAt: last.createdAt, id: last.id }
            : null;
    return { items, next };
}
