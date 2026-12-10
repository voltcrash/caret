import { batch, createSignal } from "solid-js";
import { appSignal } from "../../app/state";
import { requireApplication } from "../../app/application";
import { clearStartupAccount } from "../../app/startup-account";
import type { AuthUser } from "../auth-types";
const [getAuthenticatedUser, setAuthenticatedUser] = appSignal(() =>
  createSignal<AuthUser | null>(null),
);
export { getAuthenticatedUser };

export function setUserState(user: AuthUser | null): void {
  batch(() => {
    const actor = user !== null && user.registered !== false ? user.uid : null;
    if (actor === null) clearStartupAccount();
    requireApplication().accountData.setActor(actor);
    setAuthenticatedUser(user);
  });
}
