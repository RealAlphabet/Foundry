import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { definePolicy, PolicyRegistry } from "../packages/foundry-policy/src/index.js";
import {
  oauth2ActionNames,
  type OAuth2ConnectionDecisionStrategy,
  type OAuth2ConnectionPolicy,
  type OAuth2LoginDecisionStrategy,
  type OAuth2LoginPolicy,
  type OAuth2ProvisioningStrategy,
  type OAuth2ProvisioningPolicy,
  type OAuthProviderStrategy,
  type OAuthTokenSet,
  type OAuthUserInfo
} from "../packages/foundry-oauth2/src/index.js";
import { createFoundryIdentityPreset } from "../packages/foundry-identity/src/index.js";

test("foundry-oauth2 module links lists and disconnects provider accounts", async () => {
  const encryptionKey = randomBytes(32);
  const provider = fakeProvider();
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: { providers: [provider] }
  });
  const registered = await core.services.auth.register({
    email: "oauth-user@example.test",
    username: "oauth-user",
    displayName: "OAuth User",
    password: "correct horse battery staple"
  });

  assert.equal(core.services.oauth, core.oauth2Module.services?.oauth);

  const authorizationUrl = core.oauth2Module.services!.oauth.getAuthorizationUrl(
    "test",
    "https://app.example.test/oauth/callback",
    "state-1",
    ["profile"]
  );
  assert.equal(authorizationUrl, "https://provider.example.test/authorize?state=state-1");

  const connection = await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(registered.user.id),
    providerKey: "test",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth/callback"
  });
  assert.equal(connection.providerKey, "test");
  assert.equal(connection.providerType, "test");
  assert.equal(connection.providerUserId, "provider-user-1");
  assert.equal(connection.loginEnabled, false);
  assert.deepEqual(connection.subject, userSubject(registered.user.id));

  const enabled = await core.oauth2Module.services!.oauth.connections.enableLogin(userSubject(registered.user.id), connection.id);
  assert.equal(enabled.loginEnabled, true);
  const disabled = await core.oauth2Module.services!.oauth.connections.disableLogin(userSubject(registered.user.id), connection.id);
  assert.equal(disabled.loginEnabled, false);

  assert.equal((await core.oauth2Module.services!.oauth.connections.list(userSubject(registered.user.id))).length, 1);
  await core.oauth2Module.services!.oauth.connections.disconnect(userSubject(registered.user.id), connection.id);
  assert.equal((await core.oauth2Module.services!.oauth.connections.list(userSubject(registered.user.id))).length, 0);

  core.close();
});

test("foundry-oauth2 exports typed action names", () => {
  assert.equal(oauth2ActionNames.connectionCompleteLink, "oauth2.connection.complete_link");
  assert.equal(oauth2ActionNames.loginComplete, "oauth2.login.complete");
});

test("foundry-oauth2 decision strategy aliases remain compatible with legacy policy names", () => {
  const connection: OAuth2ConnectionDecisionStrategy = {} as OAuth2ConnectionPolicy;
  const login: OAuth2LoginDecisionStrategy = {} as OAuth2LoginPolicy;
  const provisioning: OAuth2ProvisioningStrategy = {} as OAuth2ProvisioningPolicy;

  assert.equal(typeof connection, "object");
  assert.equal(typeof login, "object");
  assert.equal(typeof provisioning, "object");
});

test("foundry-oauth2 instruments authorization flow operations", async () => {
  const points: Array<{ name: string; tags?: Record<string, unknown> }> = [];
  const encryptionKey = randomBytes(32);
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    observability: {
      metrics: {
        increment(name, _value, tags) {
          points.push({ name, tags });
        },
        observe(name, _value, tags) {
          points.push({ name, tags });
        },
        gauge() {}
      }
    },
    oauth2: {
      providers: [fakeProvider()],
      allowedRedirectUris: ["https://app.example.test/oauth2/callback"]
    }
  });
  try {
    await core.oauth2Module.services!.oauth.startAuthorization({
      providerKey: "test",
      kind: "login",
      redirectUri: "https://app.example.test/oauth2/callback",
      subjectKey: "oauth2:test"
    });

    assert.ok(points.some((point) => point.name === "foundry.oauth2.flow.operation"));
    assert.ok(points.some((point) => point.tags?.providerKey === "test" && point.tags.operation === "start"));
  } finally {
    core.close();
  }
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
  const providerCalls = { exchanges: 0 };
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    actions: { policies },
    oauth2: {
      providers: [fakeProvider(providerCalls)],
      actionPolicies: {
        [oauth2ActionNames.connectionCompleteLink]: { refs: [{ name: "oauth2.complete.denied" }] }
      }
    }
  });
  const registered = await core.services.auth.register({
    email: "oauth-policy@example.test",
    username: "oauth-policy",
    displayName: "OAuth Policy",
    password: "correct horse battery staple"
  });
  assert.equal(registered.status, "authenticated");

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
        state: "blocked-before-provider",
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

test("foundry-oauth2 login complete uses auth session issuer for linked accounts", async () => {
  const encryptionKey = randomBytes(32);
  const provider = fakeProvider();
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: { providers: [provider] }
  });
  const registered = await core.services.auth.register({
    email: "oauth-login@example.test",
    username: "oauth-login",
    displayName: "OAuth Login",
    password: "correct horse battery staple"
  });
  assert.equal(registered.status, "authenticated");

  await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(registered.user.id),
    providerKey: "test",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth2/callback"
  });
  const [connection] = await core.oauth2Module.services!.oauth.connections.list(userSubject(registered.user.id));
  await core.oauth2Module.services!.oauth.connections.enableLogin(userSubject(registered.user.id), connection!.id);

  const loggedIn = await core.oauth2Module.services!.oauth.completeLogin({
    providerKey: "test",
    code: "code-2",
    redirectUri: "https://app.example.test/oauth2/login/callback"
  });

  assert.equal(loggedIn.status, "authenticated");
  assert.equal(loggedIn.user.id, registered.user.id);
  assert.ok(loggedIn.token);

  core.close();
});

test("foundry-oauth2 login route policies run before session issuance", async () => {
  const encryptionKey = randomBytes(32);
  const policies = new PolicyRegistry([
    definePolicy("oauth2.login.denied", {
      evaluate() {
        return { effect: "deny", reason: "oauth2_login_denied", publicMessage: "OAuth2 login denied" };
      }
    })
  ]);
  const providerCalls = { exchanges: 0 };
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    actions: { policies },
    oauth2: {
      providers: [fakeProvider(providerCalls)],
      actionPolicies: {
        [oauth2ActionNames.loginComplete]: { refs: [{ name: "oauth2.login.denied" }] }
      }
    }
  });

  const server = createServer(core.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await fetch(`${baseUrl}/oauth2/test/login/callback`, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({
        code: "code-1",
        state: "blocked-before-provider",
        redirectUri: "https://app.example.test/oauth2/login/callback"
      })
    });
    const body = await response.json() as { status?: string; reason?: string };

    assert.equal(response.status, 403);
    assert.equal(body.status, "blocked");
    assert.equal(body.reason, "oauth2_login_denied");
    assert.equal(providerCalls.exchanges, 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    core.close();
  }
});

test("foundry-oauth2 route action checks run before provider callbacks", async () => {
  const encryptionKey = randomBytes(32);
  const providerCalls = { exchanges: 0 };
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: {
      providers: [fakeProvider(providerCalls)],
      actions: {
        [oauth2ActionNames.loginComplete]: {
          checks: [
            {
              name: "oauth2.login.check.denied",
              evaluate() {
                return { effect: "deny", reason: "oauth2_login_check_denied", message: "OAuth2 login check denied" };
              }
            }
          ]
        }
      }
    }
  });

  const server = createServer(core.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await fetch(`${baseUrl}/oauth2/test/login/callback`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: "code-1",
        state: "blocked-before-provider",
        redirectUri: "https://app.example.test/oauth2/login/callback"
      })
    });
    const body = await response.json() as { status?: string; reason?: string };

    assert.equal(response.status, 403);
    assert.equal(body.status, "blocked");
    assert.equal(body.reason, "oauth2_login_check_denied");
    assert.equal(providerCalls.exchanges, 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    core.close();
  }
});

test("foundry-oauth2 registry supports multiple instances of the same provider type", async () => {
  const encryptionKey = randomBytes(32);
  const loginProvider = fakeProvider({ exchanges: 0 }, {
    providerKey: "discord-login",
    providerType: "discord",
    providerUserId: "discord-user-1",
    loginEnabledByDefault: true
  });
  const communityProvider = fakeProvider({ exchanges: 0 }, {
    providerKey: "discord-community",
    providerType: "discord",
    providerUserId: "discord-user-1"
  });
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: { providers: [loginProvider, communityProvider] }
  });
  const registered = await core.services.auth.register({
    email: "multi-discord@example.test",
    username: "multi-discord",
    displayName: "Multi Discord",
    password: "correct horse battery staple"
  });

  const loginConnection = await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(registered.user.id),
    providerKey: "discord-login",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth2/callback"
  });
  const communityConnection = await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(registered.user.id),
    providerKey: "discord-community",
    code: "code-2",
    redirectUri: "https://app.example.test/oauth2/callback"
  });

  assert.equal(loginConnection.providerType, "discord");
  assert.equal(loginConnection.providerKey, "discord-login");
  assert.equal(loginConnection.loginEnabled, true);
  assert.equal(communityConnection.providerType, "discord");
  assert.equal(communityConnection.providerKey, "discord-community");
  assert.equal(communityConnection.loginEnabled, false);
  assert.equal((await core.oauth2Module.services!.oauth.connections.list(userSubject(registered.user.id))).length, 2);

  core.close();
});

test("foundry-oauth2 allows multiple external accounts for one provider instance", async () => {
  const encryptionKey = randomBytes(32);
  const provider = sequenceProvider([
    "discord-user-1",
    "discord-user-2"
  ], { providerKey: "discord-community", providerType: "discord" });
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: { providers: [provider] }
  });
  const registered = await core.services.auth.register({
    email: "multi-account@example.test",
    username: "multi-account",
    displayName: "Multi Account",
    password: "correct horse battery staple"
  });

  await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(registered.user.id),
    providerKey: "discord-community",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth2/callback"
  });
  await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(registered.user.id),
    providerKey: "discord-community",
    code: "code-2",
    redirectUri: "https://app.example.test/oauth2/callback"
  });

  const connections = await core.oauth2Module.services!.oauth.connections.list(userSubject(registered.user.id));
  assert.equal(connections.length, 2);
  assert.deepEqual(new Set(connections.map((connection) => connection.providerUserId)), new Set([
    "discord-user-1",
    "discord-user-2"
  ]));

  core.close();
});

test("foundry-oauth2 rejects linking the same provider account to another user", async () => {
  const encryptionKey = randomBytes(32);
  const provider = fakeProvider(undefined, { providerKey: "discord-login", providerType: "discord" });
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: { providers: [provider] }
  });
  const first = await core.services.auth.register({
    email: "first-discord@example.test",
    username: "first-discord",
    displayName: "First Discord",
    password: "correct horse battery staple"
  });
  const second = await core.services.auth.register({
    email: "second-discord@example.test",
    username: "second-discord",
    displayName: "Second Discord",
    password: "correct horse battery staple"
  });

  await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(first.user.id),
    providerKey: "discord-login",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth2/callback"
  });
  await assert.rejects(
    () => core.oauth2Module.services!.oauth.complete({
      subject: userSubject(second.user.id),
      providerKey: "discord-login",
      code: "code-2",
      redirectUri: "https://app.example.test/oauth2/callback"
    }),
    /OAuth account already linked/
  );

  core.close();
});

test("foundry-oauth2 login refuses linked accounts until login is enabled", async () => {
  const encryptionKey = randomBytes(32);
  const provider = fakeProvider();
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: { providers: [provider] }
  });
  const registered = await core.services.auth.register({
    email: "oauth-login-disabled@example.test",
    username: "oauth-login-disabled",
    displayName: "OAuth Login Disabled",
    password: "correct horse battery staple"
  });

  await core.oauth2Module.services!.oauth.complete({
    subject: userSubject(registered.user.id),
    providerKey: "test",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth2/callback"
  });

  await assert.rejects(
    () => core.oauth2Module.services!.oauth.completeLogin({
      providerKey: "test",
      code: "code-2",
      redirectUri: "https://app.example.test/oauth2/login/callback"
    }),
    /OAuth account is not enabled for login/
  );

  core.close();
});

test("foundry-oauth2 dedicated policies can deny linking and login", async () => {
  const encryptionKey = randomBytes(32);
  const connectionPolicy: OAuth2ConnectionPolicy = {
    async evaluate() {
      return { effect: "deny", reason: "link_denied", message: "Link denied" };
    }
  };
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: {
      providers: [fakeProvider()],
      connection: { policy: connectionPolicy }
    }
  });
  const registered = await core.services.auth.register({
    email: "oauth-link-policy@example.test",
    username: "oauth-link-policy",
    displayName: "OAuth Link Policy",
    password: "correct horse battery staple"
  });

  await assert.rejects(
    () => core.oauth2Module.services!.oauth.complete({
      subject: userSubject(registered.user.id),
      providerKey: "test",
      code: "code-1",
      redirectUri: "https://app.example.test/oauth2/callback"
    }),
    /Link denied/
  );
  assert.equal((await core.oauth2Module.services!.oauth.connections.list(userSubject(registered.user.id))).length, 0);

  core.close();

  const loginPolicy: OAuth2LoginPolicy = {
    async evaluate() {
      return { effect: "deny", reason: "login_denied", message: "Login denied" };
    }
  };
  const loginCore = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: {
      providers: [fakeProvider()],
      login: { policy: loginPolicy }
    }
  });
  const loginRegistered = await loginCore.services.auth.register({
    email: "oauth-login-policy@example.test",
    username: "oauth-login-policy",
    displayName: "OAuth Login Policy",
    password: "correct horse battery staple"
  });
  const connection = await loginCore.oauth2Module.services!.oauth.complete({
    subject: userSubject(loginRegistered.user.id),
    providerKey: "test",
    code: "code-1",
    redirectUri: "https://app.example.test/oauth2/callback"
  });
  await loginCore.oauth2Module.services!.oauth.connections.enableLogin(userSubject(loginRegistered.user.id), connection.id);

  await assert.rejects(
    () => loginCore.oauth2Module.services!.oauth.completeLogin({
      providerKey: "test",
      code: "code-2",
      redirectUri: "https://app.example.test/oauth2/login/callback"
    }),
    /Login denied/
  );

  loginCore.close();
});

test("foundry-oauth2 provisioning policy can link an unknown oauth account for login", async () => {
  const encryptionKey = randomBytes(32);
  const provider = fakeProvider(undefined, {
    providerKey: "discord-login",
    providerType: "discord",
    loginEnabledByDefault: false
  });
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: { providers: [provider] }
  });
  const registered = await core.services.auth.register({
    email: "oauth-provisioned@example.test",
    username: "oauth-provisioned",
    displayName: "OAuth Provisioned",
    password: "correct horse battery staple"
  });

  await assert.rejects(
    () => core.oauth2Module.services!.oauth.completeLogin({
      providerKey: "discord-login",
      code: "code-1",
      redirectUri: "https://app.example.test/oauth2/login/callback"
    }),
    /OAuth account is not linked/
  );
  core.close();

  let targetUserId = "";
  const provisioningPolicy: OAuth2ProvisioningPolicy = {
    async evaluate() {
      return {
        effect: "link_to_user",
        subject: { type: "user", id: targetUserId },
        loginEnabled: true
      };
    }
  };
  const provisioningCore = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: {
      providers: [provider],
      provisioning: { policy: provisioningPolicy }
    }
  });
  const targetUser = await provisioningCore.authModule.repositories!.users.create({
    email: registered.user.email,
    username: registered.user.username,
    displayName: registered.user.displayName,
    avatarUrl: registered.user.avatarUrl
  });
  targetUserId = targetUser.id;

  const loggedIn = await provisioningCore.oauth2Module.services!.oauth.completeLogin({
    providerKey: "discord-login",
    code: "code-2",
    redirectUri: "https://app.example.test/oauth2/login/callback"
  });
  assert.equal(loggedIn.status, "authenticated");
  assert.equal(loggedIn.user.id, targetUser.id);
  const connections = await provisioningCore.oauth2Module.services!.oauth.connections.list(userSubject(loggedIn.user.id));
  assert.equal(connections.length, 1);
  assert.equal(connections[0]!.loginEnabled, true);

  provisioningCore.close();
});

test("foundry-oauth2 routes persist state and use pkce for link callbacks", async () => {
  const encryptionKey = randomBytes(32);
  const providerCalls: FakeProviderCalls = { exchanges: 0 };
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: {
      allowedRedirectUris: ["https://app.example.test/oauth2/callback"],
      providers: [fakeProvider(providerCalls)]
    }
  });
  const registered = await core.services.auth.register({
    email: "oauth-state@example.test",
    username: "oauth-state",
    displayName: "OAuth State",
    password: "correct horse battery staple"
  });

  const server = createServer(core.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const authorize = await fetch(
      `${baseUrl}/oauth2/test/authorize?redirectUri=${encodeURIComponent("https://app.example.test/oauth2/callback")}`,
      { headers: { authorization: `Bearer ${registered.token}` } }
    );
    const authorizeBody = await authorize.json() as { authorizationUrl: string; state: string; expiresAt: string };
    assert.equal(authorize.status, 200);
    assert.ok(authorizeBody.state);
    assert.ok(authorizeBody.expiresAt);
    assert.match(authorizeBody.authorizationUrl, /code_challenge=/);
    assert.match(authorizeBody.authorizationUrl, /code_challenge_method=S256/);

    const callback = await fetch(`${baseUrl}/oauth2/test/callback`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${registered.token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        code: "code-1",
        state: authorizeBody.state,
        redirectUri: "https://app.example.test/oauth2/callback"
      })
    });
    const callbackBody = await callback.json() as { connection?: { providerKey: string } };
    assert.equal(callback.status, 201);
    assert.equal(callbackBody.connection?.providerKey, "test");
    assert.equal(providerCalls.exchanges, 1);
    assert.ok(providerCalls.lastCodeVerifier);

    const replay = await fetch(`${baseUrl}/oauth2/test/callback`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${registered.token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        code: "code-2",
        state: authorizeBody.state,
        redirectUri: "https://app.example.test/oauth2/callback"
      })
    });
    assert.equal(replay.status, 401);
    assert.equal(providerCalls.exchanges, 1);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    core.close();
  }
});

test("foundry-oauth2 routes reject unallowed redirect uris before starting a flow", async () => {
  const encryptionKey = randomBytes(32);
  const core = await createFoundryIdentityPreset({
    databasePath: ":memory:",
    encryptionKey,
    oauth2: {
      allowedRedirectUris: ["https://app.example.test/oauth2/callback"],
      providers: [fakeProvider()]
    }
  });
  const registered = await core.services.auth.register({
    email: "oauth-redirect@example.test",
    username: "oauth-redirect",
    displayName: "OAuth Redirect",
    password: "correct horse battery staple"
  });

  const server = createServer(core.app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await fetch(
      `${baseUrl}/oauth2/test/authorize?redirectUri=${encodeURIComponent("https://evil.example.test/callback")}`,
      { headers: { authorization: `Bearer ${registered.token}` } }
    );
    assert.equal(response.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    core.close();
  }
});

interface FakeProviderCalls {
  exchanges: number;
  lastCodeVerifier?: string;
}

function fakeProvider(
  calls: FakeProviderCalls = { exchanges: 0 },
  options: {
    providerKey?: string;
    providerType?: string;
    providerUserId?: string;
    loginEnabledByDefault?: boolean;
  } = {}
): OAuthProviderStrategy {
  return {
    providerKey: options.providerKey ?? "test",
    providerType: options.providerType ?? "test",
    login: { enabledByDefault: options.loginEnabledByDefault },
    getAuthorizationUrl(input) {
      const url = new URL("https://provider.example.test/authorize");
      url.searchParams.set("state", input.state);
      if (input.codeChallenge) {
        url.searchParams.set("code_challenge", input.codeChallenge);
        url.searchParams.set("code_challenge_method", input.codeChallengeMethod ?? "S256");
      }
      return url.toString();
    },
    async exchangeCodeForTokens(input): Promise<OAuthTokenSet> {
      calls.exchanges += 1;
      calls.lastCodeVerifier = input.codeVerifier;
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
        providerUserId: options.providerUserId ?? "provider-user-1",
        email: "oauth@example.test"
      };
    }
  };
}

function sequenceProvider(
  providerUserIds: string[],
  options: { providerKey: string; providerType: string }
): OAuthProviderStrategy {
  let index = 0;
  const provider = fakeProvider({ exchanges: 0 }, options);
  return {
    ...provider,
    async getUserInfo(): Promise<OAuthUserInfo> {
      const providerUserId = providerUserIds[Math.min(index, providerUserIds.length - 1)];
      index += 1;
      return {
        providerUserId: providerUserId!,
        email: "oauth@example.test"
      };
    }
  };
}

function userSubject(id: string) {
  return { type: "user", id };
}
