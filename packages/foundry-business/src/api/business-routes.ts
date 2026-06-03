import { Router, type RequestHandler } from "express";
import {
  createHttpActionContext,
  optionalInteger,
  optionalString,
  paginationFromQuery,
  requireHttpSubject,
  requiredString,
  routeParam,
  sendActionInterruption,
  type ActionRunner,
  type ActionTransactionManager,
  type HttpSubjectResolver
} from "foundation-core";
import { businessActionNames, type BusinessActionName } from "../core/actions.js";
import type { BusinessServices } from "../core/services.js";

export interface BusinessApiOptions {
  authGuard: RequestHandler;
  subjectResolver: HttpSubjectResolver;
  services: BusinessServices;
  actions: ActionRunner;
  transactionManager: ActionTransactionManager;
}

export function createBusinessRoutes(options: BusinessApiOptions): Router {
  const router = Router();
  const auth = options.authGuard;
  const services = options.services;
  const actions = options.actions;

  router.get("/currencies", auth, async (_req, res, next) => {
    try { res.json({ currencies: await services.currencies.list() }); } catch (error) { next(error); }
  });

  router.get("/prices", auth, async (_req, res, next) => {
    try { res.json({ prices: await services.prices.list() }); } catch (error) { next(error); }
  });

  router.get("/wallets", auth, async (req, res, next) => {
    try { res.json({ wallets: await services.wallets.list(subject(req).subject) }); } catch (error) { next(error); }
  });

  router.post("/wallets", auth, async (req, res, next) => {
    try { res.status(201).json({ wallet: await services.wallets.create(subject(req).subject) }); } catch (error) { next(error); }
  });

  router.get("/wallets/:id/balances", auth, async (req, res, next) => {
    try { res.json({ balances: await services.wallets.balances(routeParam(req.params.id)) }); } catch (error) { next(error); }
  });

  router.get("/balances", auth, async (req, res, next) => {
    try {
      const wallets = await services.wallets.list(subject(req).subject);
      const balances = (await Promise.all(wallets.map((wallet) => services.wallets.balances(wallet.id)))).flat();
      res.json({ balances });
    } catch (error) { next(error); }
  });

  router.get("/inventory", auth, async (req, res, next) => {
    try { res.json({ items: await services.inventory.list(subject(req).subject) }); } catch (error) { next(error); }
  });

  router.get("/entitlements", auth, async (req, res, next) => {
    try { res.json({ entitlements: await services.entitlements.list(subject(req).subject) }); } catch (error) { next(error); }
  });

  router.get("/products", auth, async (_req, res, next) => {
    try { res.json({ products: await services.products.list() }); } catch (error) { next(error); }
  });

  router.post("/products/:id/purchase", auth, async (req, res, next) => {
    try {
      const productId = routeParam(req.params.id);
      const current = subject(req);
      const result = await actions.run(
        businessActionNames.productPurchase,
        actionContext(req, businessActionNames.productPurchase, current, { type: "business.product", id: productId }, {
          optionKey: optionalString(req.body.optionKey)
        }),
        () =>
          services.products.purchase(current.subject, productId, {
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
      const page = await services.purchases.list(subject(req).subject, paginationFromQuery(req.query));
      res.json({
        purchases: page.items,
        nextCursor: page.nextCursor
      });
    } catch (error) { next(error); }
  });

  router.get("/quotes", auth, async (req, res, next) => {
    try {
      const page = await services.purchases.quotes(subject(req).subject, paginationFromQuery(req.query));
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
      const page = await services.subscriptions.list(subject(req).subject, paginationFromQuery(req.query));
      res.json({ subscriptions: page.items, nextCursor: page.nextCursor });
    } catch (error) { next(error); }
  });

  router.post("/subscriptions", auth, async (req, res, next) => {
    try {
      const planId = requiredString(req.body.planId, "planId");
      const current = subject(req);
      const subscription = await actions.run(
        businessActionNames.subscriptionCreate,
        actionContext(req, businessActionNames.subscriptionCreate, current, { type: "business.plan", id: planId }),
        () =>
          services.subscriptions.create(current.subject, planId, {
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
      const current = subject(req);
      const subscription = await actions.run(
        businessActionNames.subscriptionRenew,
        actionContext(req, businessActionNames.subscriptionRenew, current, { type: "business.subscription", id: subscriptionId }),
        () =>
          services.subscriptions.renew(current.subject, subscriptionId, {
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
      const current = subject(req);
      const subscription = await actions.run(
        businessActionNames.subscriptionCancelAtPeriodEnd,
        actionContext(req, businessActionNames.subscriptionCancelAtPeriodEnd, current, { type: "business.subscription", id: subscriptionId }),
        () => services.subscriptions.cancelAtPeriodEnd(current.subject, subscriptionId)
      );
      if (sendActionInterruption(res, subscription)) return;
      res.json({ subscription });
    } catch (error) { next(error); }
  });

  router.post("/subscriptions/:id/cancel", auth, async (req, res, next) => {
    try {
      const subscriptionId = routeParam(req.params.id);
      const current = subject(req);
      const subscription = await actions.run(
        businessActionNames.subscriptionCancel,
        actionContext(req, businessActionNames.subscriptionCancel, current, { type: "business.subscription", id: subscriptionId }),
        () => services.subscriptions.cancelNow(current.subject, subscriptionId)
      );
      if (sendActionInterruption(res, subscription)) return;
      res.json({ subscription });
    } catch (error) { next(error); }
  });

  router.post("/coupons/:code/redeem", auth, async (req, res, next) => {
    try {
      const code = routeParam(req.params.code);
      const current = subject(req);
      const coupon = await actions.run(
        businessActionNames.couponRedeem,
        actionContext(req, businessActionNames.couponRedeem, current, { type: "business.coupon", id: code }),
        () =>
          services.coupons.redeem(current.subject, code, {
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
      const current = subject(req);
      const giftCard = await actions.run(
        businessActionNames.giftCardRedeem,
        actionContext(req, businessActionNames.giftCardRedeem, current, { type: "business.gift_card", id: code }),
        () =>
          services.giftCards.redeem(current.subject, code, {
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

  function subject(req: Parameters<HttpSubjectResolver>[0]) {
    return requireHttpSubject(req, options.subjectResolver);
  }
}

function actionContext(
  req: Parameters<HttpSubjectResolver>[0],
  action: BusinessActionName,
  subject: ReturnType<typeof requireHttpSubject>,
  target: Parameters<typeof createHttpActionContext>[0]["target"],
  metadata: Record<string, unknown> = {}
){
  return createHttpActionContext({
    req,
    action,
    subject,
    target,
    metadata
  });
}

function optionalWalletMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (!entries.every(([key, walletId]) => key.length > 0 && typeof walletId === "string" && walletId.length > 0)) {
    throw new Error("walletsByCurrencyId must be a record of currency ids to wallet ids");
  }
  return Object.fromEntries(entries) as Record<string, string>;
}
