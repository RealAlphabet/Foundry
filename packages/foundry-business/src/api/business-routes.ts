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

  router.get("/currencies", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const currencies = await actions.run(
        businessActionNames.currencyList,
        actionContext(req, businessActionNames.currencyList, current, { type: "business.currency" }),
        () => services.currencies.list()
      );
      if (sendActionInterruption(res, currencies)) return;
      res.json({ currencies });
    } catch (error) { next(error); }
  });

  router.get("/prices", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const prices = await actions.run(
        businessActionNames.priceList,
        actionContext(req, businessActionNames.priceList, current, { type: "business.price" }),
        () => services.prices.list()
      );
      if (sendActionInterruption(res, prices)) return;
      res.json({ prices });
    } catch (error) { next(error); }
  });

  router.get("/wallets", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const wallets = await actions.run(
        businessActionNames.walletList,
        actionContext(req, businessActionNames.walletList, current, { type: "business.wallet" }),
        () => services.wallets.list(current.subject)
      );
      if (sendActionInterruption(res, wallets)) return;
      res.json({ wallets });
    } catch (error) { next(error); }
  });

  router.post("/wallets", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const wallet = await actions.run(
        businessActionNames.walletCreate,
        actionContext(req, businessActionNames.walletCreate, current, { type: "business.wallet" }),
        () => services.wallets.create(current.subject),
        { transactionManager: options.transactionManager }
      );
      if (sendActionInterruption(res, wallet)) return;
      res.status(201).json({ wallet });
    } catch (error) { next(error); }
  });

  router.get("/wallets/:id/balances", auth, async (req, res, next) => {
    try {
      const walletId = routeParam(req.params.id);
      const current = subject(req);
      const balances = await actions.run(
        businessActionNames.walletBalanceList,
        actionContext(req, businessActionNames.walletBalanceList, current, { type: "business.wallet", id: walletId }),
        () => services.wallets.balances(walletId)
      );
      if (sendActionInterruption(res, balances)) return;
      res.json({ balances });
    } catch (error) { next(error); }
  });

  router.get("/balances", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const balances = await actions.run(
        businessActionNames.balanceList,
        actionContext(req, businessActionNames.balanceList, current, { type: "business.balance" }),
        async () => {
          const wallets = await services.wallets.list(current.subject);
          return (await Promise.all(wallets.map((wallet) => services.wallets.balances(wallet.id)))).flat();
        }
      );
      if (sendActionInterruption(res, balances)) return;
      res.json({ balances });
    } catch (error) { next(error); }
  });

  router.get("/inventory", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const items = await actions.run(
        businessActionNames.inventoryList,
        actionContext(req, businessActionNames.inventoryList, current, { type: "business.inventory" }),
        () => services.inventory.list(current.subject)
      );
      if (sendActionInterruption(res, items)) return;
      res.json({ items });
    } catch (error) { next(error); }
  });

  router.get("/entitlements", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const entitlements = await actions.run(
        businessActionNames.entitlementList,
        actionContext(req, businessActionNames.entitlementList, current, { type: "business.entitlement" }),
        () => services.entitlements.list(current.subject)
      );
      if (sendActionInterruption(res, entitlements)) return;
      res.json({ entitlements });
    } catch (error) { next(error); }
  });

  router.get("/products", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const products = await actions.run(
        businessActionNames.productList,
        actionContext(req, businessActionNames.productList, current, { type: "business.product" }),
        () => services.products.list()
      );
      if (sendActionInterruption(res, products)) return;
      res.json({ products });
    } catch (error) { next(error); }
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
      const current = subject(req);
      const page = await actions.run(
        businessActionNames.purchaseList,
        actionContext(req, businessActionNames.purchaseList, current, { type: "business.purchase" }, paginationFromQuery(req.query)),
        () => services.purchases.list(current.subject, paginationFromQuery(req.query))
      );
      if (sendActionInterruption(res, page)) return;
      res.json({
        purchases: page.items,
        nextCursor: page.nextCursor
      });
    } catch (error) { next(error); }
  });

  router.get("/quotes", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const page = await actions.run(
        businessActionNames.quoteList,
        actionContext(req, businessActionNames.quoteList, current, { type: "business.quote" }, paginationFromQuery(req.query)),
        () => services.purchases.quotes(current.subject, paginationFromQuery(req.query))
      );
      if (sendActionInterruption(res, page)) return;
      res.json({
        quotes: page.items,
        nextCursor: page.nextCursor
      });
    } catch (error) { next(error); }
  });

  router.get("/plans", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const plans = await actions.run(
        businessActionNames.planList,
        actionContext(req, businessActionNames.planList, current, { type: "business.plan" }),
        () => services.subscriptions.plans()
      );
      if (sendActionInterruption(res, plans)) return;
      res.json({ plans });
    } catch (error) { next(error); }
  });

  router.get("/subscriptions", auth, async (req, res, next) => {
    try {
      const current = subject(req);
      const page = await actions.run(
        businessActionNames.subscriptionList,
        actionContext(req, businessActionNames.subscriptionList, current, { type: "business.subscription" }, paginationFromQuery(req.query)),
        () => services.subscriptions.list(current.subject, paginationFromQuery(req.query))
      );
      if (sendActionInterruption(res, page)) return;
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
