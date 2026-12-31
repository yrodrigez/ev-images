import { invalid } from "../errors.js";

export const VISIBILITIES = ["public", "restricted", "private"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** Who can see an image. The lists are only used when it is restricted. */
export interface AccessRule {
    readonly visibility: Visibility;
    readonly userIds: readonly string[];
    readonly roles: readonly string[];
}

export interface AccessPatch {
    visibility?: Visibility | undefined;
    userIds?: readonly string[] | undefined;
    roles?: readonly string[] | undefined;
}

export const PUBLIC_ACCESS: AccessRule = {
    visibility: "public",
    userIds: [],
    roles: [],
};
export const PRIVATE_ACCESS: AccessRule = {
    visibility: "private",
    userIds: [],
    roles: [],
};

const normalise = (values: readonly string[]) => [...new Set(values)].sort();

export function createAccessRule(
    visibility: Visibility,
    userIds: readonly string[] = [],
    roles: readonly string[] = []
): AccessRule {
    const listed = userIds.length + roles.length;
    if (visibility === "restricted" && listed === 0) {
        throw invalid("A restricted image needs at least one user or role");
    }
    if (visibility !== "restricted" && listed > 0) {
        throw invalid("Users and roles can only be listed when restricted");
    }
    return {
        visibility,
        userIds: normalise(userIds),
        roles: normalise(roles),
    };
}

export const isEmptyPatch = (patch: AccessPatch): boolean =>
    patch.visibility === undefined &&
    patch.userIds === undefined &&
    patch.roles === undefined;

/** Applies a partial change. Lists that are not mentioned are kept. */
export function patchAccessRule(
    current: AccessRule,
    patch: AccessPatch
): AccessRule {
    const visibility = patch.visibility ?? current.visibility;
    const keepLists = visibility === "restricted";
    return createAccessRule(
        visibility,
        patch.userIds ?? (keepLists ? current.userIds : []),
        patch.roles ?? (keepLists ? current.roles : [])
    );
}

export const sameAccess = (a: AccessRule, b: AccessRule): boolean =>
    a.visibility === b.visibility &&
    JSON.stringify(normalise(a.userIds)) ===
        JSON.stringify(normalise(b.userIds)) &&
    JSON.stringify(normalise(a.roles)) === JSON.stringify(normalise(b.roles));
