import type { ActionHooks } from "./action-types.js";

export function mergeHooks(...items: Array<ActionHooks | undefined>): Required<ActionHooks> {
  return {
    beforeAction: composeHooks(items.map((item) => item?.beforeAction)),
    afterAction: composeHooks(items.map((item) => item?.afterAction)),
    onDenied: composeHooks(items.map((item) => item?.onDenied)),
    onChallenge: composeHooks(items.map((item) => item?.onChallenge)),
    onCommitted: composeHooks(items.map((item) => item?.onCommitted)),
    onError: composeHooks(items.map((item) => item?.onError))
  };
}

export async function callHook<THook extends (...args: any[]) => Promise<void> | void>(
  hook: THook,
  ...args: Parameters<THook>
): Promise<void> {
  await hook(...args);
}

function composeHooks<THook extends (...args: any[]) => Promise<void> | void>(
  hooks: Array<THook | undefined>
): THook {
  return (async (...args: Parameters<THook>) => {
    for (const hook of hooks) {
      await hook?.(...args);
    }
  }) as THook;
}

