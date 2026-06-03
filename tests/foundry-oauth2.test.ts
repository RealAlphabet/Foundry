import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { definePolicy, PolicyRegistry } from "../packages/foundry-policy/src/index.js";
import {
  createOAuth2Module,
  oauth2ActionNames,
  type OAuthProviderStrategy,
  type OAuthTokenSet,
  type OAuthUserInfo
} from "../packages/foundry-oauth2/src/index.js";
import { createFoundationCore, type OAuthConnectionRepository } from "../src/index.js";

test("foundry-oauth2 module links lists and disconnects provider accounts", async () => {
  const encryptionKey = randomBytes(32);
  const core = createFoundationCore({ databasePath: ":memory:", encryptionKey });
  const registered = await core.services.auth.register({
    email: "oauth-user@example.test",
    username: "oauth-user",
    displayName: "OAuth User",
    password: "correct horse battery staple"
  });

  const provider = fakeProvider();
  const oauth2Module = createOAuth2Module({
    encryptionKey,
    providers: [provider],
    repositories: {
      connections: core.repositories.oauthConnections as OAuthConnectionRepository
    },
    routes: { enabled: false }
  });
  await core.register(oauth2Module);

  assert.equal(core.services.oauth, oauth2Module.services?.oauth);

  const authorizationUrl = oauth2Module.services!.oauth.getAuthorizationUrl(
    "test",
    "https://app.example.test/oauth/callback",
    "state-1",
    ["profile"]
  );
  assert.equal(authorizationUrl, "https://provider.example.test/authorize?state=state-1");

  const connection = await oauth2Module.services!.oauth.complete({
    actorId: registered.user.id,
    provider: "test",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth/callback"
  });
  assert.equal(connection.provider, "test");
  assert.equal(connection.providerUserId, "provider-user-1");

  assert.equal((await oauth2Module.services!.oauth.list(registered.user.id)).length, 1);
  await oauth2Module.services!.oauth.disconnect(registered.user.id, connection.id);
  assert.equal((await oauth2Module.services!.oauth.list(registered.user.id)).length, 0);

  core.close();
});

test("foundry-oauth2 exports typed action names", () => {
  assert.equal(oauth2ActionNames.connectionCompleteLink, "oauth2.connection.complete_link");
  assert.equal(oauth2ActionNames.loginComplete, "oauth2.login.complete");
});

test("foundry-oauth2 routes run action policies before provider callbacks", async () => {
  const encryptionKey = randomBytes(32);
  const policies = new PolicyRegistry([
    definePolicy("oauth2.complete.denied", {
      evaluate() {
        return { effect: "deny", reason: "oauth2_complete_denied", publicMessage: "OAuth2 complete denied" };
      }
    })
  ]);
  const core = createFoundationCore({
    databasePath: ":memory:",
    encryptionKey,
    actions: { policies }
  });
  const registered = await core.services.auth.register({
    email: "oauth-policy@example.test",
    username: "oauth-policy",
    displayName: "OAuth Policy",
    password: "correct horse battery staple"
  });
  assert.equal(registered.status, "authenticated");

  const providerCalls = { exchanges: 0 };
  const oauth2Module = createOAuth2Module({
    encryptionKey,
    mountPath: "/oauth2",
    providers: [fakeProvider(providerCalls)],
    repositories: {
      connections: core.repositories.oauthConnections as OAuthConnectionRepository
    },
    actionPolicies: {
      [oauth2ActionNames.connectionCompleteLink]: { refs: [{ name: "oauth2.complete.denied" }] }
    }
  });
  await core.register(oauth2Module);

  const server = createServer(core.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await fetch(`${baseUrl}/oauth2/test/callback`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${registered.token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        code: "code-1",
        redirectUri: "https://app.example.test/oauth/callback"
      })
    });
    const body = await response.json() as { status?: string; reason?: string; message?: string };

    assert.equal(response.status, 403);
    assert.equal(body.status, "blocked");
    assert.equal(body.reason, "oauth2_complete_denied");
    assert.equal(providerCalls.exchanges, 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    core.close();
  }
});

function fakeProvider(calls: { exchanges: number } = { exchanges: 0 }): OAuthProviderStrategy {
  return {
    provider: "test",
    getAuthorizationUrl(input) {
      return `https://provider.example.test/authorize?state=${input.state}`;
    },
    async exchangeCodeForTokens(): Promise<OAuthTokenSet> {
      calls.exchanges += 1;
      return {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        scopes: ["profile"]
      };
    },
    async refreshTokens(): Promise<OAuthTokenSet> {
      return {
        accessToken: "new-access-token",
        scopes: ["profile"]
      };
    },
    async getUserInfo(): Promise<OAuthUserInfo> {
      return {
        providerUserId: "provider-user-1",
        email: "oauth@example.test"
      };
    }
  };
}
