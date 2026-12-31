import { describe, expect, it } from "vitest";
import { accessForUpload } from "../../../src/domain/entities/image.js";
import {
    createAccessRule,
    type AccessRule,
} from "../../../src/domain/value-objects/access-rule.js";
import { image, personalFolder, publicFolder } from "./builders.js";

const now = new Date("2026-02-01T00:00:00Z");
const open: AccessRule = { visibility: "public", userIds: [], roles: [] };
const closed: AccessRule = { visibility: "private", userIds: [], roles: [] };
const officers: AccessRule = {
    visibility: "restricted",
    userIds: [],
    roles: ["officer"],
};

describe("visibility of an uploaded image", () => {
    it("is private by default", () => {
        expect(accessForUpload(null, undefined)).toEqual(closed);
    });
    it("copies the default of its folder", () => {
        expect(accessForUpload(personalFolder(officers), undefined)).toEqual(
            officers
        );
    });
    it("prefers the requested visibility", () => {
        expect(accessForUpload(personalFolder(officers), open)).toEqual(open);
    });
    it("is always public in the public folder", () => {
        expect(accessForUpload(publicFolder(), undefined)).toEqual(open);
        expect(() => accessForUpload(publicFolder(), closed)).toThrow(
            /public folder/i
        );
    });
});

describe("moving an image", () => {
    it("into the public folder publishes it", () => {
        const moved = image(closed).moveTo(null, publicFolder(), now);
        expect(moved.access).toEqual(open);
    });
    it("out of the public folder takes the default of the destination", () => {
        const from = publicFolder();
        expect(
            image(open).moveTo(from, personalFolder(officers), now).access
        ).toEqual(officers);
        expect(image(open).moveTo(from, null, now).access).toEqual(closed);
    });
    it("between personal folders keeps its visibility", () => {
        const moved = image(officers).moveTo(null, personalFolder(open), now);
        expect(moved.access).toEqual(officers);
        expect(moved.linkVersion).toBe(1);
    });
});

describe("signed view URLs stop working", () => {
    it("when access changes", () => {
        expect(image(closed).withAccess(officers, now).linkVersion).toBe(2);
    });
    it("when the image goes to the trash", () => {
        expect(image(closed).trash(now).linkVersion).toBe(2);
    });
    it("but not when the same access is set again", () => {
        expect(
            image(officers).withAccess({ ...officers }, now).linkVersion
        ).toBe(1);
    });
});

describe("access rules", () => {
    it("restricted needs at least one user or role", () => {
        expect(() => createAccessRule("restricted", [], [])).toThrow(
            /at least one/i
        );
    });
    it("lists only make sense for restricted", () => {
        expect(() => createAccessRule("private", ["a"], [])).toThrow();
    });
    it("ignores repeated entries and order", () => {
        expect(createAccessRule("restricted", ["b", "a", "b"], [])).toEqual({
            visibility: "restricted",
            userIds: ["a", "b"],
            roles: [],
        });
    });
});
