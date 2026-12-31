/** The authenticated person behind a request. Anonymous requests have none. */
export interface Actor {
    readonly userId: string;
    readonly roles: readonly string[];
    readonly permissions: readonly string[];
    readonly isAdmin: boolean;
    readonly isTemporal: boolean;
}
