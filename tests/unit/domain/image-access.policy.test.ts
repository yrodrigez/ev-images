import { describe, expect, it } from "vitest";
import {
    assertCanChangeAccess,
    canCreate,
    canManage,
    canViewContent,
    canViewMetadata,
} from "../../../src/domain/policies/image-access.policy.js";
import type { AccessRule } from "../../../src/domain/value-objects/access-rule.js";
import { actor, image } from "./builders.js";

const open: AccessRule = { visibility: "public", userIds: [], roles: [] };
const closed: AccessRule = { visibility: "private", userIds: [], roles: [] };
const limited: AccessRule = {
    visibility: "restricted",
    userIds: ["friend"],
    roles: ["officer"],
};

const people = {
    anonymous: null,
    owner: actor({ userId: "owner" }),
    "listed user": actor({ userId: "friend" }),
    "listed role": actor({ roles: ["raider", "officer"] }),
    stranger: actor({ roles: ["raider"] }),
    manager: actor({ permissions: ["image.management"] }),
    admin: actor({ isAdmin: true }),
};

describe("who sees the content of an image", () => {
    it.each<[AccessRule["visibility"], AccessRule, (keyof typeof people)[]]>([
        [
            "public",
            open,
            [
                "anonymous",
                "owner",
                "listed user",
                "listed role",
                "stranger",
                "manager",
                "admin",
            ],
        ],
        ["restricted", limited, ["owner", "listed user", "listed role"]],
        ["private", closed, ["owner"]],
    ])("%s", (_name, access, allowed) => {
        const viewers = Object.entries(people)
            .filter(([, person]) => canViewContent(person, image(access)))
            .map(([name]) => name);
        expect(viewers).toEqual(allowed);
    });
});

describe("managers", () => {
    it("see the metadata of a private image, but strangers do not", () => {
        expect(canViewMetadata(people.manager, image(closed))).toBe(true);
        expect(canViewMetadata(people.admin, image(closed))).toBe(true);
        expect(canViewMetadata(people.stranger, image(closed))).toBe(false);
        expect(canViewMetadata(null, image(closed))).toBe(false);
    });

    it("may make someone else's image private", () => {
        expect(() =>
            assertCanChangeAccess(people.manager, image(open), closed)
        ).not.toThrow();
    });

    it.each([open, limited])(
        "may not open up someone else's image to %o",
        (next) => {
            expect(() =>
                assertCanChangeAccess(people.manager, image(closed), next)
            ).toThrow(/only its owner/i);
        }
    );

    it("keep full control over their own images", () => {
        const own = actor({
            userId: "owner",
            permissions: ["image.management"],
        });
        expect(() =>
            assertCanChangeAccess(own, image(closed), open)
        ).not.toThrow();
    });
});

describe("permissions", () => {
    it("image.create allows creating, unless the account is temporary", () => {
        const permissions = ["image.create"];
        expect(canCreate(actor({ permissions }))).toBe(true);
        expect(canCreate(actor({ permissions, isTemporal: true }))).toBe(false);
        expect(canCreate(actor())).toBe(false);
    });

    it("admins create and manage implicitly", () => {
        expect(canCreate(actor({ roles: ["admin"] }))).toBe(true);
        expect(canManage(actor({ roles: ["admin"] }))).toBe(true);
        expect(canManage(actor({ isAdmin: true }))).toBe(true);
        expect(canManage(actor({ permissions: ["image.create"] }))).toBe(false);
    });
});
