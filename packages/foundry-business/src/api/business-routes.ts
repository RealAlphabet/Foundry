import { Router, type Request, type Response } from "express";
import { requireAuth, type AuthenticationService } from "foundry-auth";
import {
  type ActionContext,
  type ActionInterruption,
  type ActionRunner,
  type ActionTransactionManager
} from "foundation-core";
import { businessActionNames, type BusinessActionName } from "../core/actions.js";
import type { BusinessServices } from "../core/services.js";
import type { SubjectReference } from "../core/types.js";

export interface BusinessApiOptions {
  auth: AuthenticationService;
  services: BusinessServices;
  actions: ActionRunner;
  transactionManager: ActionTransactionManager;
}

export function createBusinessRoutes(options: BusinessApiOptions): Router {
  const router = Router();
  const auth = requireAuth(options.auth);
  const services = options.services;
  const actions = options.actions;

  router.get("/currencies", auth, async (_req, res, next) => {
    try { res.json({ currencies: await services.currencies.list() }); } catch (error) { next(error); }
  });

  router.get("/prices", auth, async (_req, res, next) => {
    try { res.json({ prices: await services.prices.list() }); } catch (error) { next(error); }
  });

  router.get("/wallets", auth, async (req, res, next) => {
    try { res.json({ wallets: await services.wallets.list(userSubject(req.user!.id)) }); } catch (error) { next(error); }
  });

  router.post("/wallets", auth, async (req, res, next) => {
    try { res.status(201).json({ wallet: await services.wallets.create(userSubject(req.user!.id)) }); } catch (error) { next(error); }
  });

  router.get("/wallets/:id/balances", auth, async (req, res, next) => {
    try { res.json({ balances: await services.wallets.balances(routeParam(req.params.id)) }); } catch (error) { next(error); }
  });

  router.get("/balances", auth, async (req, res, next) => {
    try {
      const wallets = await services.wallets.list(userSubject(req.user!.id));
      const balances = (await Promise.all(wallets.map((wallet) => services.wallets.balances(wallet.id)))).flat();
      res.json({ balances });
    } catch (error) { next(error); }
  });

  router.get("/inventory", auth, async (req, res, next) => {
    try { res.json({ items: await services.inventory.list(userSubject(req.user!.id)) }); } catch (error) { next(error); }
  });

  router.get("/entitlements", auth, async (req, res, next) => {
    try { res.json({ entitlements: await services.entitlements.list(userSubject(req.user!.id)) }); } catch (error) { next(error); }
  });

  router.get("/products", auth, async (_req, res, next) => {
    try { res.json({ products: await services.products.list() }); } catch (error) { next(error); }
  });

  router.post("/products/:id/purchase", auth, async (req, res, next) => {
    try {
      const productId = routeParam(req.params.id);
      const result = await actions.run(
        businessActionNames.productPurchase,
        actionContext(req, businessActionNames.productPurchase, { type: "business.product", id: productId }, {
          optionKey: optionalString(req.body.optionKey)
        }),
        () =>
          services.products.purchase(userSubject(req.user!.id), productId, {
            optionKey: requiredString(req.body.optionKey, "optionKey"),
            idempotencyKey: optionalString(req.body.idempotencyKey),
            walletsByCurrencyId: optionalWalletMap(req.body.walletsByCurrencyId),
            spendWalletsByCurrencyId: optionalWalletMap(req.body.spendWalletsByCurrencyId),
            grantWalletsByCurrencyId: optionalWalletMap(req.body.grantWalletsByCurrencyId)
          }),
        { transactionManager: options.transactionManager }
      );
      if (sendActionInterruption(res, result)) return;
      res.json({
        result
      });
    } catch (error) { next(error); }
  });

  router.get("/purchases", auth, async (req, res, next) => {
    try {
      const page = await services.purchases.list(userSubject(req.user!.id), paginationFromQuery(req.query));
      res.json({
        purchases: page.items,
        nextCursor: page.nextCursor
      });
    } catch (error) { next(error); }
  });

  router.get("/quotes", auth, async (req, res, next) => {
    try {
      const page = await services.purchases.quotes(userSubject(req.user!.id), paginationFromQuery(req.query));
      res.json({
        quotes: page.items,
        nextCursor: page.nextCursor
      });
    } catch (error) { next(error); }
  });

  router.get("/plans", auth, async (_req, res, next) => {
    try { res.json({ plans: await services.subscriptions.plans() }); } catch (error) { next(error); }
  });

  router.get("/subscriptions", auth, async (req, res, next) => {
    try {
      const page = await services.subscriptions.list(userSubject(req.user!.id), paginationFromQuery(req.query));
      res.json({ subscriptions: page.items, nextCursor: page.nextCursor });
    } catch (error) { next(error); }
  });

  router.post("/subscriptions", auth, async (req, res, next) => {
    try {
      const planId = requiredString(req.body.planId, "planId");
      const subscription = await actions.run(
        businessActionNames.subscriptionCreate,
        actionContext(req, businessActionNames.subscriptionCreate, { type: "business.plan", id: planId }),
        () =>
          services.subscriptions.create(userSubject(req.user!.id), planId, {
            idempotencyKey: optionalString(req.body.idempotencyKey),
            walletsByCurrencyId: optionalWalletMap(req.body.walletsByCurrencyId)
          }),
        { transactionManager: options.transactionManager }
      );
      if (sendActionInterruption(res, subscription)) return;
      res.status(201).json({
        subscription
      });
    } catch (error) { next(error); }
  });

  router.post("/subscriptions/:id/renew", auth, async (req, res, next) => {
    try {
      const subscriptionId = routeParam(req.params.id);
      const subscription = await actions.run(
        businessActionNames.subscriptionRenew,
        actionContext(req, businessActionNames.subscriptionRenew, { type: "business.subscription", id: subscriptionId }),
        () =>
          services.subscriptions.renew(userSubject(req.user!.id), subscriptionId, {
            idempotencyKey: optionalString(req.body.idempotencyKey),
            walletsByCurrencyId: optionalWalletMap(req.body.walletsByCurrencyId)
          }),
        { transactionManager: options.transactionManager }
      );
      if (sendActionInterruption(res, subscription)) return;
      res.json({
        subscription
      });
    } catch (error) { next(error); }
  });

  router.post("/subscriptions/:id/cancel-at-period-end", auth, async (req, res, next) => {
    try {
      const subscriptionId = routeParam(req.params.id);
      const subscription = await actions.run(
        businessActionNames.subscriptionCancelAtPeriodEnd,
        actionContext(req, businessActionNames.subscriptionCancelAtPeriodEnd, { type: "business.subscription", id: subscriptionId }),
        () => services.subscriptions.cancelAtPeriodEnd(userSubject(req.user!.id), subscriptionId)
      );
      if (sendActionInterruption(res, subscription)) return;
      res.json({ subscription });
    } catch (error) { next(error); }
  });

  router.post("/subscriptions/:id/cancel", auth, async (req, res, next) => {
    try {
      const subscriptionId = routeParam(req.params.id);
      const subscription = await actions.run(
        businessActionNames.subscriptionCancel,
        actionContext(req, businessActionNames.subscriptionCancel, { type: "business.subscription", id: subscriptionId }),
        () => services.subscriptions.cancelNow(userSubject(req.user!.id), subscriptionId)
      );
      if (sendActionInterruption(res, subscription)) return;
      res.json({ subscription });
    } catch (error) { next(error); }
  });

  router.post("/coupons/:code/redeem", auth, async (req, res, next) => {
    try {
      const code = routeParam(req.params.code);
      const coupon = await actions.run(
        businessActionNames.couponRedeem,
        actionContext(req, businessActionNames.couponRedeem, { type: "business.coupon", id: code }),
        () =>
          services.coupons.redeem(userSubject(req.user!.id), code, {
            idempotencyKey: optionalString(req.body.idempotencyKey),
            walletsByCurrencyId: optionalWalletMap(req.body.walletsByCurrencyId)
          }),
        { transactionManager: options.transactionManager }
      );
      if (sendActionInterruption(res, coupon)) return;
      res.json({
        coupon
      });
    } catch (error) { next(error); }
  });

  router.post("/gift-cards/:code/redeem", auth, async (req, res, next) => {
    try {
      const code = routeParam(req.params.code);
      const giftCard = await actions.run(
        businessActionNames.giftCardRedeem,
        actionContext(req, businessActionNames.giftCardRedeem, { type: "business.gift_card", id: code }),
        () =>
          services.giftCards.redeem(userSubject(req.user!.id), code, {
            idempotencyKey: optionalString(req.body.idempotencyKey),
            walletsByCurrencyId: optionalWalletMap(req.body.walletsByCurrencyId)
          }),
        { transactionManager: options.transactionManager }
      );
      if (sendActionInterruption(res, giftCard)) return;
      res.json({
        giftCard
      });
    } catch (error) { next(error); }
  });

  return router;
}

function actionContext(
  req: Request,
  action: BusinessActionName,
  target: ActionContext["target"],
  metadata: Record<string, unknown> = {}
): ActionContext {
  return {
    action,
    subject: { type: "user", id: req.user!.id },
    actor: { type: "user", id: req.user!.id },
    actorId: req.user!.id,
    subjectKey: `user:${req.user!.id}`,
    ipAddress: req.ip,
    userAgent: req.header("user-agent") ?? undefined,
    target,
    request: {
      method: req.method,
      path: req.path,
      route: typeof req.route?.path === "string" ? req.route.path : undefined
    },
    metadata: {
      ...metadata,
      userId: req.user!.id,
      sessionId: req.session?.id
    }
  };
}

function sendActionInterruption(res: Response, value: unknown): value is ActionInterruption {
  if (!isActionInterruption(value)) return false;
  if (value.status === "challenge_required") {
    res.status(202).json(value);
    return true;
  }
  res.status(value.reason === "rate_limited" ? 429 : 403).json(value);
  return true;
}

function isActionInterruption(value: unknown): value is ActionInterruption {
  return (
    !!value &&
    typeof value === "object" &&
    "status" in value &&
    (value.status === "blocked" || value.status === "challenge_required")
  );
}

function userSubject(userId: string): SubjectReference {
  return { type: "user", id: userId };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${field} is required`);
  }
  return value;
}

function optionalWalletMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (!entries.every(([key, walletId]) => key.length > 0 && typeof walletId === "string" && walletId.length > 0)) {
    throw new Error("walletsByCurrencyId must be a record of currency ids to wallet ids");
  }
  return Object.fromEntries(entries) as Record<string, string>;
}

function paginationFromQuery(query: Record<string, unknown>): { limit?: number; cursor?: string } {
  return {
    limit: optionalInteger(query.limit),
    cursor: optionalString(query.cursor)
  };
}

function optionalInteger(value: unknown): number | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error("Pagination values must be positive integers");
  }
  return parsed;
}

function routeParam(value: string | string[] | undefined): string {
  if (typeof value !== "string") {
    throw new Error("Missing route parameter");
  }
  return value;
}
