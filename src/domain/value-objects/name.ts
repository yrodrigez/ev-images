import { invalid } from "../errors.js";

const MAX_LENGTH = 255;

export function parseName(raw: string): string {
    const name = raw.trim().normalize("NFC");
    if (name.length === 0 || name.length > MAX_LENGTH) {
        throw invalid(`Names must have between 1 and ${MAX_LENGTH} characters`);
    }
    if (/[\p{Cc}/\\]/u.test(name)) {
        throw invalid("Names cannot contain slashes or control characters");
    }
    return name;
}
