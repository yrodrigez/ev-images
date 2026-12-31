export type ErrorKind =
    | "invalid"
    | "unauthorized"
    | "forbidden"
    | "not-found"
    | "conflict"
    | "too-large"
    | "unsupported-type"
    | "unavailable";

/** An expected failure whose message and code are safe to show to clients. */
export class DomainError extends Error {
    constructor(
        readonly kind: ErrorKind,
        readonly code: string,
        message: string,
        options?: ErrorOptions
    ) {
        super(message, options);
        this.name = "DomainError";
    }
}

export const invalid = (message: string, code = "VALIDATION_ERROR") =>
    new DomainError("invalid", code, message);
export const unauthorized = (message = "Authentication required") =>
    new DomainError("unauthorized", "UNAUTHORIZED", message);
export const forbidden = (message: string, code = "FORBIDDEN") =>
    new DomainError("forbidden", code, message);
export const imageNotFound = () =>
    new DomainError("not-found", "IMAGE_NOT_FOUND", "Image not found");
export const folderNotFound = () =>
    new DomainError("not-found", "FOLDER_NOT_FOUND", "Folder not found");
export const conflict = (message: string, code = "CONFLICT") =>
    new DomainError("conflict", code, message);
export const tooLarge = (message: string) =>
    new DomainError("too-large", "PAYLOAD_TOO_LARGE", message);
export const unsupportedType = (message: string) =>
    new DomainError("unsupported-type", "UNSUPPORTED_IMAGE", message);
