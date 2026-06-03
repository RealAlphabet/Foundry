import { randomBytes } from "node:crypto";
import express from "express";
import { createFoundryIdentityPreset } from "foundry-identity";
import {
  MemoryDiagnosticsRegistry,
  MemoryHealthCheckRegistry,
  type FoundryObservability,
  type LogEvent,
  type ObservabilityAttributes,
  type Span
} from "foundry-observability";
import { createBusinessModule, type BusinessModule, type SubjectReference } from "foundry-business";

function encryptionKeyFromEnv(): Buffer {
  const value = process.env.ENCRYPTION_KEY_HEX;
  return value ? Buffer.from(value, "hex") : randomBytes(32);
}

class ConsoleSpan implements Span {
  private readonly startedAt = performance.now();
  private readonly attributes: ObservabilityAttributes = {};

  constructor(private readonly name: string, attributes: ObservabilityAttributes = {}) {
    Object.assign(this.attributes, attributes);
    console.info("[trace:start]", name, attributes);
  }

  setAttribute(name: string, value: string | number | boolean | undefined): void {
    this.attributes[name] = value;
  }

  end(error?: unknown): void {
    const durationMs = Math.round((performance.now() - this.startedAt) * 100) / 100;
    console.info("[trace:end]", this.name, { durationMs, error: error instanceof Error ? error.message : undefined, ...this.attributes });
  }
}

const logger = {
  debug: (event: LogEvent) => console.debug("[debug]", event),
  info: (event: LogEvent) => console.info("[info]", event),
  warn: (event: LogEvent) => console.warn("[warn]", event),
  error: (event: LogEvent) => console.error("[error]", event)
};

const metrics = {
  increment: (name: string, value = 1, tags: ObservabilityAttributes = {}) => console.info("[metric:count]", name, value, tags),
  observe: (name: string, value: number, tags: ObservabilityAttributes = {}) => console.info("[metric:observe]", name, value, tags),
  gauge: (name: string, value: number, tags: ObservabilityAttributes = {}) => console.info("[metric:gauge]", name, value, tags)
};

const health = new MemoryHealthCheckRegistry();
const diagnostics = new MemoryDiagnosticsRegistry();

const observability: Partial<FoundryObservability> = {
  logger,
  metrics,
  tracer: {
    startSpan(name, attributes) {
      return new ConsoleSpan(name, attributes);
    }
  },
  health,
  diagnostics
};

const foundry = await createFoundryIdentityPreset({
  databasePath: process.env.DATABASE_PATH ?? "business-observability.sqlite",
  encryptionKey: encryptionKeyFromEnv(),
  observability
});

const businessModule = createBusinessModule({
  sqlite: {
    path: process.env.BUSINESS_DATABASE_PATH ?? "business-observability.sqlite"
  }
});

await foundry.register(businessModule);
await foundry.start();

foundry.app.use(express.json());

foundry.app.get("/example/health", async (_req, res) => {
  res.json(await health.run());
});

foundry.app.get("/example/diagnostics", async (_req, res) => {
  res.json(await diagnostics.collect());
});

foundry.app.post("/example/wallets", async (req, res, next) => {
  try {
    const business = requireBusinessModule(businessModule);
    const subject: SubjectReference = {
      type: "user",
      id: typeof req.body.userId === "string" ? req.body.userId : "demo-user"
    };

    const wallet = await business.services.wallets.create(subject);
    res.status(201).json({ wallet });
  } catch (error) {
    next(error);
  }
});

foundry.app.post("/example/grant-starter", async (req, res, next) => {
  try {
    const business = requireBusinessModule(businessModule);
    const subject: SubjectReference = {
      type: "user",
      id: typeof req.body.userId === "string" ? req.body.userId : "demo-user"
    };
    const walletId = typeof req.body.walletId === "string" ? req.body.walletId : undefined;
    if (!walletId) {
      res.status(400).json({ error: "walletId is required" });
      return;
    }

    const result = await business.repositories.transactions.run(async (tx) => {
      const currency =
        (await tx.currencies.findByCode("credits")) ??
        (await tx.currencies.create({
          code: "credits",
          displayName: "Credits",
          decimals: 0,
          transferable: true
        }));

      const wallet = await tx.wallets.findById(walletId);
      if (!wallet || wallet.owner.type !== subject.type || wallet.owner.id !== subject.id) {
        throw new Error("Wallet not found for subject");
      }

      const ledger = await tx.ledger.transact({
        transaction: {
          reason: "example.starter_grant",
          idempotencyKey: `example.starter:${subject.type}:${subject.id}`,
          referenceType: "example",
          referenceId: "starter"
        },
        entries: [{ walletId: wallet.id, currencyId: currency.id, amount: "100" }]
      });

      const entitlement = await tx.entitlements.grant({
        subject,
        key: "ExampleAccess",
        revokedAt: undefined
      });

      await tx.outbox.append({
        type: "example.starter.granted",
        actor: subject,
        payload: {
          subject,
          walletId: wallet.id,
          transactionId: ledger.transaction.id,
          entitlementId: entitlement.id
        }
      });

      return { subject, wallet, transaction: ledger.transaction, entitlement };
    });

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

function requireBusinessModule(module: BusinessModule): Required<Pick<BusinessModule, "services" | "repositories">> {
  if (!module.services || !module.repositories) {
    throw new Error("Business module is not registered");
  }
  return { services: module.services, repositories: module.repositories };
}

const port = Number(process.env.PORT ?? 4100);
foundry.app.listen(port, () => {
  console.info(`Foundry Business observability example listening on http://localhost:${port}`);
});
