/** Partner shops: approving them, their commission and paying them. */
import express from 'express';
import { Shop, SHOP_DOCUMENTS, REQUIRED_DOCUMENTS } from '../../models/Shop.js';
import { SellerService } from '../../models/SellerService.js';
import { ShopPayout } from '../../models/ShopPayout.js';
import { ShopPayoutRequest } from '../../models/ShopPayoutRequest.js';
import { getSettings } from '../../models/Settings.js';
import { activeZones, zoneAt } from '../../services/zones.js';
import { totals, owedOrders, payShop, approveShopPayoutRequest, rejectShopPayoutRequest } from '../../services/shopEarnings.js';
import {
  adminList as adminListCommissionDeposits,
  getReceiptForAdmin as getCommissionDepositReceipt,
  approveDeposit as approveCommissionDeposit,
  rejectDeposit as rejectCommissionDeposit,
} from '../../services/shopCommissionDeposit.js';
import { sendUpload } from '../../utils/sendUpload.js';
import { requireId } from '../../utils/query.js';
import { HttpError, text, parseOptionalExpected } from '../../utils/http.js';

const router = express.Router();

async function respond(res, status = 200) {
  const [shops, sellerServices, zones, settings, owed, payouts] = await Promise.all([
    // Drafts have not asked for approval yet.
    Shop.find({ status: { $ne: 'draft' } }).sort({ submittedAt: -1 }),
    SellerService.find()
      .populate('categoryId', 'name status')
      .populate('subcategoryId', 'name status')
      .sort({ itemName: 1 }),
    activeZones(),
    getSettings(),
    owedOrders({}),
    ShopPayout.find().sort({ at: -1 }).limit(100).populate('shop', 'name'),
  ]);
  const servicesByShop = new Map();
  for (const svc of sellerServices) {
    const sid = String(svc.sellerId);
    const list = servicesByShop.get(sid) ?? [];
    list.push({
      id: svc.id,
      name: svc.itemName,
      price: svc.price,
      status: svc.status,
      categoryName: svc.categoryId?.name || '',
      subcategoryName: svc.subcategoryId?.name || '',
    });
    servicesByShop.set(sid, list);
  }
  const shopOwedById = new Map(
    await Promise.all(
      shops.map(async (shop) => [
        shop.id,
        await totals(owed.filter((order) => String(order.shop.id) === shop.id)),
      ]),
    ),
  );
  res.status(status).json({
    commissionRate: settings.shopCommissionRate,
    commissionSettlementThreshold: settings.assignment.commissionSettlementThreshold,
    documentTypes: SHOP_DOCUMENTS,
    shops: shops.map((shop) => {
      const shopOwed = shopOwedById.get(shop.id);
      return {
        id: shop.id,
        name: shop.name,
        ownerName: shop.ownerName,
        phone: shop.phone,
        address: shop.address,
        gstin: shop.gstin,
        location: shop.location,
        zone: zoneAt(zones, shop.location)?.name ?? null,
        status: shop.status,
        note: shop.note,
        open: shop.open,
        commissionRate: shop.commissionRate,
        payTo: shop.payTo ? { method: shop.payTo.method, account: shop.payTo.account } : null,
        documents: Object.keys(SHOP_DOCUMENTS).filter((type) => shop.documents?.[type]?.file),
        owed: shopOwed,
        // What the shop still must pay the admin: the ledger's net balance
        // against the shop, not just its cumulative commission.
        outstandingCommission: Math.round(Math.max(-shopOwed.amount, 0) * 100) / 100,
        commissionHold: shop.commissionHold,
        services: servicesByShop.get(shop.id) ?? [],
        categories: shop.categories.map((c) => ({
          id: c.id,
          name: c.name,
          items: c.items.map((i) => ({ id: i.id, name: i.name, price: i.price, pricingModel: i.pricingModel })),
        })),
      };
    }),
    payouts: payouts.map((p) => ({
      id: p.id,
      shopName: p.shop?.name ?? 'Removed shop',
      orders: p.orders,
      amount: p.amount,
      reference: p.reference,
      at: p.at,
    })),
  });
}

async function findShop(id) {
  const shop = await Shop.findById(requireId(id, 'Shop'));
  if (!shop) throw new HttpError(404, 'Shop not found');
  return shop;
}

function readRate(value) {
  const rate = Math.round(Number(value) * 100) / 100;
  if (text(value) === '' || !(rate >= 0 && rate <= 100)) throw new HttpError(400, 'Commission must be 0 to 100');
  return rate;
}

router.get('/', (_req, res) => respond(res));

// Applies to orders booked from now on.
router.put('/commission', async (req, res) => {
  const settings = await getSettings();
  settings.shopCommissionRate = readRate(req.body?.rate);
  await settings.save();
  await respond(res);
});

/** A shop's own rate; empty returns it to the general one. */
router.put('/:id/commission', async (req, res) => {
  const shop = await findShop(req.params.id);
  shop.commissionRate = text(req.body?.rate) === '' ? null : readRate(req.body.rate);
  await shop.save();
  await respond(res);
});

router.get('/:id/documents/:type', async (req, res) => {
  const shop = await findShop(req.params.id);
  const { type } = req.params;
  const file = Object.hasOwn(SHOP_DOCUMENTS, type) && shop.documents?.[type]?.file;
  if (!file) throw new HttpError(404, 'This document has not been uploaded');
  await sendUpload(res, file);
});

router.post('/:id/payout', async (req, res) => {
  const shop = await findShop(req.params.id);
  const reference = text(req.body?.reference);
  if (reference.length < 3 || reference.length > 60) {
    throw new HttpError(400, 'Enter the payment reference (3 to 60 characters)');
  }
  const expected = Number(req.body?.expected);
  if (!Number.isFinite(expected)) throw new HttpError(400, 'Invalid request');
  await payShop(shop, { expected, reference, paidBy: req.admin.email });
  await respond(res, 201);
});

/** Shops asking to be paid everything they are currently owed. */
router.get('/payout-requests', async (_req, res) => {
  const [requests, orders] = await Promise.all([
    ShopPayoutRequest.find({ status: 'pending' }).sort({ requestedAt: 1 }).populate('shop', 'name'),
    owedOrders({}),
  ]);
  const byShop = new Map();
  for (const order of orders) {
    const sid = String(order.shop.id);
    const list = byShop.get(sid) ?? [];
    list.push(order);
    byShop.set(sid, list);
  }
  const currentByRequest = await Promise.all(
    requests.map((r) => (r.shop ? totals(byShop.get(String(r.shop._id)) ?? []) : { amount: 0, orders: 0 })),
  );
  res.json(
    requests.map((r, i) => {
      const current = currentByRequest[i];
      return {
        id: r.id,
        shopId: r.shop?.id,
        shopName: r.shop?.name ?? 'Removed shop',
        requestedAmount: r.amount,
        requestedOrders: r.orders,
        amount: current.amount,
        orders: current.orders,
        requestedAt: r.requestedAt,
      };
    }),
  );
});

router.post('/payout-requests/:id/approve', async (req, res) => {
  const request = await ShopPayoutRequest.findOne({ _id: requireId(req.params.id, 'Request'), status: 'pending' });
  if (!request) throw new HttpError(409, 'This request has already been decided');
  const expected = parseOptionalExpected(req.body?.expected);
  const payout = await approveShopPayoutRequest(request, { paidBy: req.admin.email, expected });
  res.json({ ok: true, payout: { id: payout.id, amount: payout.amount, orders: payout.orders } });
});

router.post('/payout-requests/:id/reject', async (req, res) => {
  const request = await ShopPayoutRequest.findOne({ _id: requireId(req.params.id, 'Request'), status: 'pending' });
  if (!request) throw new HttpError(409, 'This request has already been decided');
  await rejectShopPayoutRequest(request, { decidedBy: req.admin.email });
  res.json({ ok: true });
});

/** Shops' "Add Money" bank-transfer payments toward outstanding commission. */
router.get('/commission-deposits', async (req, res) => {
  res.json(await adminListCommissionDeposits({ status: req.query.status }));
});

router.get('/commission-deposits/:id/receipt', async (req, res) => {
  const receipt = await getCommissionDepositReceipt(requireId(req.params.id, 'Deposit'));
  await sendUpload(res, receipt);
});

router.post('/commission-deposits/:id/approve', async (req, res) => {
  const { payout } = await approveCommissionDeposit(requireId(req.params.id, 'Deposit'), { adminEmail: req.admin.email });
  res.json({ ok: true, payout: { id: payout.id, amount: payout.amount } });
});

router.post('/commission-deposits/:id/reject', async (req, res) => {
  await rejectCommissionDeposit(requireId(req.params.id, 'Deposit'), { adminEmail: req.admin.email, note: req.body?.note });
  res.json({ ok: true });
});

// What each decision leaves the shop as, and which shops it applies to.
const DECISIONS = {
  approve: { to: 'approved', from: ['pending', 'rejected', 'blocked'] },
  reject: { to: 'rejected', from: ['pending'], needsReason: true },
  block: { to: 'blocked', from: ['approved'], needsReason: true },
};

router.post('/:id/:decision', async (req, res) => {
  const decision = Object.hasOwn(DECISIONS, req.params.decision) && DECISIONS[req.params.decision];
  if (!decision) throw new HttpError(404, 'Not found');
  const note = text(req.body?.reason);
  if (decision.needsReason && (note.length < 3 || note.length > 200)) throw new HttpError(400, 'Enter a reason');

  const current = await findShop(req.params.id);
  if (decision.to === 'approved' && REQUIRED_DOCUMENTS.some((type) => !current.documents?.[type]?.file)) {
    throw new HttpError(409, 'This shop has not uploaded all its documents');
  }
  const shop = await Shop.findOneAndUpdate(
    // Details changed since they were read must be looked at again.
    { _id: current._id, status: { $in: decision.from }, updatedAt: current.updatedAt },
    {
      status: decision.to,
      note: decision.needsReason ? note : '',
      decidedAt: new Date(),
      decidedBy: req.admin.email,
    },
  );
  if (!shop) throw new HttpError(409, 'This shop has changed. Refresh and try again.');
  await respond(res);
});

export default router;
