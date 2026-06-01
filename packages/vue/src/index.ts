import { computed, inject, provide, ref, type InjectionKey, type Ref } from "vue";
import { FoundationClient, type ClientSession, type ClientUser } from "@foundation/client";

export interface FoundationVueState {
  client: FoundationClient;
  user: Ref<ClientUser | null>;
  session: Ref<ClientSession | null>;
  refresh(): Promise<void>;
}

const foundationKey: InjectionKey<FoundationVueState> = Symbol("foundation");

export function provideFoundation(client: FoundationClient): FoundationVueState {
  const user = ref<ClientUser | null>(null);
  const session = ref<ClientSession | null>(null);

  const state: FoundationVueState = {
    client,
    user,
    session,
    async refresh() {
      const me = await client.auth.me();
      user.value = me.user;
      session.value = me.session;
    }
  };

  provide(foundationKey, state);
  return state;
}

export function useFoundation(): FoundationVueState {
  const state = inject(foundationKey);
  if (!state) {
    throw new Error("Foundation client was not provided");
  }
  return state;
}

export function useSession(): Ref<ClientSession | null> {
  return useFoundation().session;
}

export function useAuthenticated() {
  const { user, session } = useFoundation();
  return computed(() => Boolean(user.value && session.value && !session.value.revokedAt));
}
