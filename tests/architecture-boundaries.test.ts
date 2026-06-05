import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const tsFile = /\.(?:ts|tsx)$/;

test("foundation-core does not import feature modules", async () => {
  const files = await listFiles(path.join(root, "src"));
  const forbiddenModules = [
    "foundry-auth",
    "foundry-oauth2",
    "foundry-business",
    "foundry-storage",
    "foundry-identity",
    "foundry-notifications"
  ];
  const violations: string[] = [];

  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const imported of importsFrom(source)) {
      if (forbiddenModules.includes(imported)) {
        violations.push(`${relative(file)} imports ${imported}`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("foundation-core does not contain identity primitives", async () => {
  const files = await listFiles(path.join(root, "src"));
  const forbiddenPatterns = [
    /\bAuthenticationService\b/,
    /\bOAuthService\b/,
    /\bTotp\b/,
    /\bPasskey\b/,
    /\bSessionRepository\b/,
    /\bUserRepository\b/,
    /\bUnauthorizedError\b/,
    /\bNotificationRepository\b/,
    /\bNotificationService\b/
  ];
  const violations: string[] = [];

  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(source)) {
        violations.push(`${relative(file)} contains ${pattern.source}`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("cross-cutting packages do not import feature modules", async () => {
  const packages = [
    "foundry-data",
    "foundry-policy",
    "foundry-acl",
    "foundry-security",
    "foundry-crypto",
    "foundry-events",
    "foundry-observability",
    "foundry-governance"
  ];
  const forbiddenModules = [
    "foundry-auth",
    "foundry-oauth2",
    "foundry-business",
    "foundry-storage",
    "foundry-identity",
    "foundry-notifications"
  ];
  const violations: string[] = [];

  for (const packageName of packages) {
    const files = await listFiles(path.join(root, "packages", packageName, "src"));
    for (const file of files) {
      const source = await readFile(file, "utf8");
      for (const imported of importsFrom(source)) {
        if (forbiddenModules.includes(imported)) {
          violations.push(`${relative(file)} imports ${imported}`);
        }
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("business and storage do not import foundry-auth", async () => {
  const packages = ["foundry-business", "foundry-storage", "foundry-oauth2"];
  const violations: string[] = [];

  for (const packageName of packages) {
    const files = await listFiles(path.join(root, "packages", packageName, "src"));
    for (const file of files) {
      const source = await readFile(file, "utf8");
      for (const imported of importsFrom(source)) {
        if (imported === "foundry-auth") {
          violations.push(`${relative(file)} imports foundry-auth`);
        }
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("module event payloads do not include obvious secret fields", async () => {
  const packages = ["foundry-auth", "foundry-oauth2", "foundry-business", "foundry-storage"];
  const forbiddenPatterns = [
    /\.emit\([\s\S]{0,500}\baccessToken\b/,
    /\.emit\([\s\S]{0,500}\brefreshToken\b/,
    /\.emit\([\s\S]{0,500}\bsecretEncrypted\b/,
    /\.emit\([\s\S]{0,500}\bbackupCode\b/,
    /\.emit\([\s\S]{0,500}\bpublicKey\b/,
    /\.emit\([\s\S]{0,500}\bproviderSession\b/
  ];
  const violations: string[] = [];

  for (const packageName of packages) {
    const files = await listFiles(path.join(root, "packages", packageName, "src"));
    for (const file of files) {
      const source = await readFile(file, "utf8");
      for (const call of eventEmitCalls(source)) {
        for (const pattern of forbiddenPatterns) {
          if (pattern.test(call)) {
            violations.push(`${relative(file)} emits ${pattern.source}`);
          }
        }
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("foundation-core keeps adapter dependencies in approved locations", async () => {
  const files = await listFiles(path.join(root, "src"));
  const violations: string[] = [];

  for (const file of files) {
    const source = await readFile(file, "utf8");
    const imported = importsFrom(source);
    const normalized = relative(file).replaceAll("\\", "/");
    if (imported.includes("better-sqlite3") && !normalized.startsWith("src/infrastructure/sqlite/")) {
      violations.push(`${relative(file)} imports better-sqlite3 outside sqlite infrastructure`);
    }
    if (imported.includes("zod") && normalized !== "src/api/middlewares/error-middleware.ts") {
      violations.push(`${relative(file)} imports zod outside error middleware`);
    }
  }

  assert.deepEqual(violations, []);
});

test("storage module does not expose hardcoded admin routes", async () => {
  const files = await listFiles(path.join(root, "packages", "foundry-storage", "src"));
  const forbiddenPatterns = [
    /\bcreateStorageAdminRoutes\b/,
    /\bStorageAdminApiOptions\b/,
    /\badminAuthorize\b/,
    /mountPath\s*\?\?\s*`\$\{mountPath\}\/admin`/,
    /router\.get\(["']\/diagnostics["']/
  ];
  const violations: string[] = [];

  for (const file of files) {
    const source = await readFile(file, "utf8");
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(source)) {
        violations.push(`${relative(file)} contains ${pattern.source}`);
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("storage module does not declare placeholder standard policies", async () => {
  const source = await readFile(path.join(root, "packages", "foundry-storage", "src", "module.ts"), "utf8");

  assert.equal(/\bpolicies\s*:\s*\[[\s\S]*storage\.upload\.max-size/.test(source), false);
  assert.equal(/\bpolicies\s*:\s*\[[\s\S]*storage\.bucket\.access/.test(source), false);
});

test("storage module does not construct concrete storage adapters", async () => {
  const source = await readFile(path.join(root, "packages", "foundry-storage", "src", "module.ts"), "utf8");
  const forbiddenPatterns = [
    /\bLocalStorageProvider\b/,
    /\bLocalStorageProviderOptions\b/,
    /\bSQLiteStoragePersistence\b/,
    /\bSQLiteStorageOptions\b/,
    /\blocal\?\s*:/,
    /\bsqlite\?\s*:/
  ];
  const violations = forbiddenPatterns
    .filter((pattern) => pattern.test(source))
    .map((pattern) => pattern.source);

  assert.deepEqual(violations, []);
});

test("package core directories do not depend on Express routing primitives", async () => {
  const packageRoot = path.join(root, "packages");
  const packageEntries = await readdir(packageRoot, { withFileTypes: true });
  const forbiddenPatterns = [
    /\bRouter\b/,
    /\bRequest\b/,
    /\bResponse\b/,
    /\bRequestHandler\b/
  ];
  const violations: string[] = [];

  for (const entry of packageEntries) {
    if (!entry.isDirectory()) continue;
    const coreDirectory = path.join(packageRoot, entry.name, "src", "core");
    if (!(await exists(coreDirectory))) continue;
    const files = await listFiles(coreDirectory);
    for (const file of files) {
      const source = await readFile(file, "utf8");
      const imported = importsFrom(source);
      if (imported.includes("express")) {
        violations.push(`${relative(file)} imports express`);
      }
      for (const pattern of forbiddenPatterns) {
        if (pattern.test(source)) {
          violations.push(`${relative(file)} contains ${pattern.source}`);
        }
      }
    }
  }

  assert.deepEqual(violations, []);
});

test("oauth2 public model is subject based", async () => {
  const files = [
    path.join(root, "packages", "foundry-oauth2", "src", "core", "oauth.ts"),
    path.join(root, "packages", "foundry-oauth2", "src", "core", "oauth-connection-repository.ts"),
    path.join(root, "packages", "client", "src", "types.ts")
  ];
  const violations: string[] = [];

  for (const file of files) {
    const source = await readFile(file, "utf8");
    if (/\bOAuthConnection[\s\S]*?\buserId\s*:/.test(source)) {
      violations.push(`${relative(file)} exposes OAuthConnection.userId`);
    }
    if (/\blistByUserId\b/.test(source)) {
      violations.push(`${relative(file)} exposes listByUserId`);
    }
  }

  assert.deepEqual(violations, []);
});

async function listFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listFiles(fullPath);
    return tsFile.test(entry.name) ? [fullPath] : [];
  }));
  return files.flat();
}

async function exists(pathname: string): Promise<boolean> {
  try {
    await readdir(pathname);
    return true;
  } catch {
    return false;
  }
}

function importsFrom(source: string): string[] {
  const imports = new Set<string>();
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?[\s\S]*?\s+from\s+["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      imports.add(match[1]!);
    }
  }

  return [...imports];
}

function eventEmitCalls(source: string): string[] {
  const calls: string[] = [];
  let index = 0;
  while (index < source.length) {
    const start = source.indexOf(".emit(", index);
    if (start === -1) break;
    let depth = 0;
    let end = start;
    for (; end < source.length; end++) {
      const character = source[end];
      if (character === "(") depth++;
      if (character === ")") {
        depth--;
        if (depth === 0) {
          end++;
          break;
        }
      }
    }
    calls.push(source.slice(start, end));
    index = end;
  }
  return calls;
}

function relative(file: string): string {
  return path.relative(root, file);
}
