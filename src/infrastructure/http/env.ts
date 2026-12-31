import type { Actor } from "../../domain/value-objects/actor.js";

export interface AppEnv {
    Variables: {
        requestId: string;
        /** Present on every route behind the authentication middleware. */
        actor: Actor;
    };
}
