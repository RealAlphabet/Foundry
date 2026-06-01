import { Router } from "express";
import { requireAuth, type AuthenticationService } from "foundation-core";
import type { BusinessServices } from "../core/services.js";

export interface BusinessApiOptions {
  auth: AuthenticationService;
  services: BusinessServices;
}

export function createBusinessRoutes(options: BusinessApiOptions): Router {
  const router = Router();
  const auth = requireAuth(options.auth);
  const services = options.services;

  router.get("/currencies", auth, async (_req, res, next) => {
    try { res.json({ currencies: await services.currencies.list() }); } catch (error) { next(error); }
  });

  router.get("/wallets", auth, async (req, res, next) => {
    try { res.json({ wallets: await services.wallets.list(req.user!.id) }); } catch (error) { next(error); }
  });

  router.post("/wallets", auth, async (req, res, next) => {
    try { res.status(201).json({ wallet: await services.wallets.create(req.user!.id) }); } catch (error) { next(error); }
  });

  router.get("/wallets/:id/balances", auth, async (req, res, next) => {
    try { res.json({ balances: await services.wallets.balances(routeParam(req.params.id)) }); } catch (error) { next(error); }
  });

  router.get("/balances", auth, async (req, res, next) => {
    try {
      const wallets = await services.wallets.list(req.user!.id);
      const balances = (await Promise.all(wallets.map((wallet) => services.wallets.balances(wallet.id)))).flat();
      res.json({ balances });
    } catch (error) { next(error); }
  });

  router.get("/inventory", auth, async (req, res, next) => {
    try { res.json({ items: await services.inventory.list(req.user!.id) }); } catch (error) { next(error); }
  });

  router.get("/entitlements", auth, async (req, res, next) => {
    try { res.json({ entitlements: await services.entitlements.list(req.user!.id) }); } catch (error) { next(error); }
  });

  router.get("/products", auth, async (_req, res, next) => {
    try { res.json({ products: await services.products.list() }); } catch (error) { next(error); }
  });

  router.get("/plans", auth, async (_req, res, next) => {
    try { res.json({ plans: await services.subscriptions.plans() }); } catch (error) { next(error); }
  });

  router.get("/subscriptions", auth, async (req, res, next) => {
    try { res.json({ subscriptions: await services.subscriptions.list(req.user!.id) }); } catch (error) { next(error); }
  });

  router.post("/subscriptions", auth, async (req, res, next) => {
    try { res.status(201).json({ subscription: await services.subscriptions.create(req.user!.id, req.body.planId) }); } catch (error) { next(error); }
  });

  router.post("/coupons/:code/redeem", auth, async (req, res, next) => {
    try { res.json({ coupon: await services.coupons.redeem(req.user!.id, routeParam(req.params.code)) }); } catch (error) { next(error); }
  });

  router.post("/gift-cards/:code/redeem", auth, async (req, res, next) => {
    try { res.json({ giftCard: await services.giftCards.redeem(req.user!.id, routeParam(req.params.code)) }); } catch (error) { next(error); }
  });

  return router;
}

function routeParam(value: string | string[] | undefined): string {
  if (typeof value !== "string") {
    throw new Error("Missing route parameter");
  }
  return value;
}
