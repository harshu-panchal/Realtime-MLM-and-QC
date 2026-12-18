import mongoose from "mongoose";
import Transaction from "../models/transaction.js";
import Seller from "../models/seller.js";
import { createLedgerEntry } from "./finance/ledgerService.js";
import { getOrCreateWallet } from "./finance/walletService.js";
import { LEDGER_DIRECTION, LEDGER_TRANSACTION_TYPE, OWNER_TYPE } from "../constants/finance.js";
import {
  handleCodOrderFinance,
  settleDeliveredOrder,
} from "./finance/orderFinanceService.js";
import { processBinaryCommission } from "./mlmService.js";
import { recordOrderSellerCommission, enforceSellerWalletStatus, chargeSellerSubscriptionForOrder, istDay } from "./sellerCommissionService.js";

/**
 * Wallet part of a 'Pay to Seller' order is held (seller Transaction "Order Payment",
 * reference SLR-WLT-<orderId>, status Pending) and credited to the seller wallet only
 * when delivery is confirmed: customer OTP verified, takeaway picked up, or admin.
 * The status guard makes it run once (no duplicate seller credit on retries).
 */
export async function releaseOrderWalletHold(order, orderIdString, { trustedDelivery = false } = {}) {
  const confirmed = !!order.otpValidatedAt || order.orderType === "takeaway" || trustedDelivery;
  if (!confirmed) return null;
  const reference = `SLR-WLT-${orderIdString}`;
  const session = await mongoose.startSession();
  let released = null;
  try {
    await session.withTransaction(async () => {
      released = await Transaction.findOneAndUpdate(
        { reference, status: "Pending" },
        {
          $set: {
            status: "Settled",
            "meta.releasedAt": new Date(),
            "meta.releasedBy": order.otpValidatedAt ? "delivery_otp" : order.orderType === "takeaway" ? "takeaway_pickup" : "admin",
          },
        },
        { new: true, session },
      );
      if (!released) return;
      // Double entry: held customer money (admin escrow) moves to the seller wallet.
      const sellerWallet = await getOrCreateWallet(OWNER_TYPE.SELLER, released.user, { session });
      const adminWallet = await getOrCreateWallet(OWNER_TYPE.ADMIN, null, { session });
      const common = {
        orderId: released.order,
        type: LEDGER_TRANSACTION_TYPE.ORDER_WALLET_HOLD_RELEASED,
        amount: Math.abs(released.amount),
        paymentMode: "DIRECT",
        reference,
        correlationId: reference,
        metadata: { orderId: orderIdString },
      };
      await createLedgerEntry(
        { ...common, walletId: adminWallet._id, actorType: OWNER_TYPE.ADMIN, actorId: null, direction: LEDGER_DIRECTION.DEBIT, description: `Order wallet hold released (order ${orderIdString})`, idempotencyKey: `${reference}-ESCROW` },
        { session },
      );
      await createLedgerEntry(
        { ...common, walletId: sellerWallet._id, actorType: OWNER_TYPE.SELLER, actorId: released.user, direction: LEDGER_DIRECTION.CREDIT, description: `Wallet payment for order ${orderIdString} credited after delivery`, idempotencyKey: `${reference}-SELLER` },
        { session },
      );
    });
  } finally {
    session.endSession();
  }
  return released;
}

/**
 * Financial side effects when order becomes delivered (mirrors orderController).
 */
export async function applyDeliveredSettlement(order, orderIdString, { trustedDelivery = false } = {}) {
  // Wallet-paid part of a 'Pay to Seller' order → seller wallet (after OTP). Done first so a
  // later settlement error cannot leave it on hold. Commission is deducted below as usual,
  // so the seller nets the payable amount.
  try {
    await releaseOrderWalletHold(order, orderIdString, { trustedDelivery });
  } catch (e) {
    console.error(`Order wallet hold release failed for ${orderIdString}:`, e.message);
  }

  const settled = await settleDeliveredOrder(order._id);

  const method = (order.payment?.method || "").toLowerCase();
  const isCod = settled.paymentMode === "COD" || method === "cash" || method === "cod";
  // Cash the rider actually collected = order total − part paid from the customer's wallet(s).
  const codCashDue = Math.max(
    0,
    Math.round(
      (Number(settled.paymentBreakdown?.grandTotal || settled.pricing?.total || 0) -
        Number(settled.pricing?.walletAmount || 0)) * 100,
    ) / 100,
  );
  if (isCod && settled.deliveryBoy && !settled.financeFlags?.codMarkedCollected && codCashDue > 0) {
    await handleCodOrderFinance(settled._id, {
      deliveryPartnerId: settled.deliveryBoy,
      amount: codCashDue,
    });
  }

  // Legacy transaction compatibility for existing seller/rider dashboards.
  await Transaction.updateMany(
    { reference: orderIdString, userModel: "Seller" },
    { status: "Settled" },
  );

  // Seller pays the admin commission for this sale (cash / online / wallet):
  // deducted from the seller wallet; auto-suspends when the wallet runs out.
  await recordOrderSellerCommission(settled);

  if (settled.deliveryBoy) {
    const deliveryEarning = Math.round(settled.paymentBreakdown?.riderPayoutTotal || 0);
    const deliveryMeta = {
      tipAmount: Math.round(settled.paymentBreakdown?.riderTipAmount || 0),
      payoutBase: Math.round(settled.paymentBreakdown?.riderPayoutBase || 0),
      payoutDistance: Math.round(settled.paymentBreakdown?.riderPayoutDistance || 0),
      payoutBonus: Math.round(settled.paymentBreakdown?.riderPayoutBonus || 0),
    };
    await Transaction.findOneAndUpdate(
      { reference: `DEL-ERN-${orderIdString}` },
      {
        $set: {
          amount: deliveryEarning,
          status: "Settled",
          meta: deliveryMeta,
        },
        $setOnInsert: {
          user: settled.deliveryBoy,
          userModel: "Delivery",
          order: settled._id,
          type: "Delivery Earning",
          reference: `DEL-ERN-${orderIdString}`,
        },
      },
      { upsert: true, new: true },
    );

    if (isCod && codCashDue > 0) {
      await Transaction.findOneAndUpdate(
        { reference: `CASH-COL-${orderIdString}` },
        {
          $setOnInsert: {
            user: settled.deliveryBoy,
            userModel: "Delivery",
            order: settled._id,
            type: "Cash Collection",
            amount: codCashDue,
            status: "Settled",
            reference: `CASH-COL-${orderIdString}`,
          },
        },
        { upsert: true, new: true },
      );
    }

    // Rider platform fee (Daily Plan) from the rider wallet, once per day. Never blocks settlement.
    try {
      const { chargeRiderPlatformFee } = await import("./delivery/deliveryEarningsService.js");
      await chargeRiderPlatformFee(settled.deliveryBoy, { orderMongoId: settled._id, orderId: orderIdString });
    } catch (e) {
      console.error("Rider platform fee from wallet failed:", e.message);
    }
  }

  // Trigger MLM Commission calculation for order entities
  const totalAmount = settled.paymentBreakdown?.grandTotal || settled.pricing?.total || order.total || 0;
  if (totalAmount > 0) {
    const customerId = order.user || order.customer;
    if (customerId) {
      processBinaryCommission({
        entityId: customerId,
        entityType: "User",
        source: "User Commission",
        amount: totalAmount,
        orderId: order._id,
        remarks: `Order #${order.orderId || order._id} User Commission`,
      }).catch((e) => console.error("Error triggering User MLM commission:", e));
    }

    if (settled.seller) {
      // 1. Process Order MLM Commission — seller IDs are generated from the
      // commission amount the seller paid to admin (client requirement).
      const sellerCommissionAmount = Number(settled.paymentBreakdown?.adminProductCommissionTotal || 0);
      if (sellerCommissionAmount > 0) {
        processBinaryCommission({
          entityId: settled.seller,
          entityType: "Seller",
          source: "Vendor Commission",
          amount: sellerCommissionAmount,
          orderId: order._id,
          remarks: `Order #${order.orderId || order._id} Seller Commission`,
        }).catch((e) => console.error("Error triggering Seller MLM commission:", e));
      }

      // 2. Seller subscription: only on a day with an order, once per day (India time).
      // The shop's own daily fee wins over the common fee from Settings.
      (async () => {
        try {
          const sellerDoc = await Seller.findById(settled.seller).select("dailySubscriptionFee name shopName");
          const dailyFee = Number(sellerDoc?.dailySubscriptionFee || 0);
          if (dailyFee > 0) {
            const day = istDay();
            const startOfDay = new Date(`${day}T00:00:00.000+05:30`);
            const alreadyDeducted = await Transaction.findOne({
              user: settled.seller,
              userModel: "Seller",
              type: "Seller Daily Subscription",
              createdAt: { $gte: startOfDay },
            });

            if (!alreadyDeducted) {
              await Transaction.create({
                user: settled.seller,
                userModel: "Seller",
                type: "Seller Daily Subscription",
                // Negative = deducted from the seller's balance (like withdrawals).
                amount: -Math.abs(dailyFee),
                status: "Settled",
                reference: `SLR-SUB-${settled.seller}-${day}`,
                meta: { note: "Daily subscription applied on first order of the day", orderId: order._id },
              });

              // Same wallet rule as commission: suspend if the wallet is now empty.
              await enforceSellerWalletStatus(settled.seller).catch((e) =>
                console.error("Wallet rules after daily subscription failed:", e.message),
              );

              await processBinaryCommission({
                entityId: settled.seller,
                entityType: "Seller",
                source: "Vendor Subscription Fee",
                amount: dailyFee,
                orderId: order._id,
                remarks: `Seller ${sellerDoc.shopName || sellerDoc.name} Daily Subscription Fee ₹${dailyFee} on Order arrival`,
              });
            }
          } else {
            await chargeSellerSubscriptionForOrder(settled.seller);
          }
        } catch (subErr) {
          console.error("Error applying seller daily subscription fee:", subErr);
        }
      })();
    }

    if (settled.deliveryBoy) {
      processBinaryCommission({
        entityId: settled.deliveryBoy,
        entityType: "Delivery",
        source: "Rider Commission",
        amount: totalAmount,
        orderId: order._id,
        remarks: `Order #${order.orderId || order._id} Delivery Commission`,
      }).catch((e) => console.error("Error triggering Delivery MLM commission:", e));
    }
  }
}
