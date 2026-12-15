/**
 * Every money calculation: the customer's bill, GST, wallet split and the driver's pay.
 * All rates come from the admin's billing settings. Nothing here touches the database.
 *
 * Prices do not include GST. Services are supplied where the business is, so GST
 * is split equally into CGST and SGST.
 */

const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

/** What a simple legacy offer takes off an item total, in whole rupees. */
function offerDiscount(offer, subtotal) {
  if (subtotal < (offer.minimum ?? 0)) return 0;
  const isPercent = offer.type === 'percent' || offer.discountType === 'percent';
  let off = isPercent ? Math.floor((subtotal * offer.value) / 100) : offer.value;
  if (offer.maxDiscount > 0) off = Math.min(off, offer.maxDiscount);
  return Math.min(off, subtotal);
}

/** Legacy helper kept for compatibility; only considers simple active offers. */
function bestOffer(offers, subtotal, isFirstOrder) {
  return offers
    .filter((offer) => offer.active && (!offer.firstOrderOnly || isFirstOrder))
    .map((offer) => ({ code: offer.code, discount: offerDiscount(offer, subtotal) }))
    .filter((offer) => offer.discount > 0)
    .sort((a, b) => b.discount - a.discount)[0];
}

/** Half of the rate each for the centre and the state. */
const halfTax = (taxable, rate) => round2((taxable * rate) / 200);

/**
 * A base fee plus whatever distance goes beyond the included stretch, at the
 * extra rate. Used for customer pickup/delivery fees and for driver payouts,
 * seller-paid or platform-paid alike.
 */
function tieredFee({ baseFee = 0, includedKm = 0, perKmAfter = 0 } = {}, distanceKm) {
  const extraKm = Math.max(0, distanceKm - includedKm);
  const amount = round2(baseFee + extraKm * perKmAfter);
  return { baseFee, includedKm, perKmAfter, distanceKm, extraKm: round2(extraKm), amount };
}

/**
 * The customer's complete bill for items worth `subtotal` rupees.
 * Supports service-specific eligible amounts, pickup/delivery charges,
 * GST calculation, wallet deduction, and final payable amount.
 */
function computeBill({
  subtotal,
  billing,
  offer = null,
  walletBalance = 0,
  rewardWalletBalance = 0,
  useWallet = false,
  paymentMethod = 'cod',
  offerSettings = {},
  // ₹0 unless the admin has switched on real pickup/delivery charges
  // (services/logistics.js legFees); the platform fee stays retired.
  pickupFee: pickupFeeIn = 0,
  deliveryFee: deliveryFeeIn = 0,
}) {
  const discount = Math.min(offer?.discount ?? 0, subtotal);
  const eligibleAmount = offer ? (offer.eligibleAmount ?? subtotal) : subtotal;
  const discountedServiceAmount = round2(subtotal - discount);

  const platformFee = 0;
  const freeDeliveryAbove = 0;
  const deliveryDiscount = 0;
  const pickupDiscount = 0;
  const deliveryFee = round2(deliveryFeeIn || 0);
  const pickupFee = round2(pickupFeeIn || 0);
  const feeValue = round2(pickupFee + deliveryFee);

  const { gst } = billing;
  const serviceRate = gst.enabled ? gst.serviceRate : 0;
  const feeRate = gst.enabled ? gst.feeRate : 0;
  const serviceHalf = halfTax(discountedServiceAmount, serviceRate);
  const feeHalf = halfTax(feeValue, feeRate);
  const tax = round2(2 * (serviceHalf + feeHalf));

  // Customers pay whole rupees; the invoice shows the rounding.
  const exact = round2(discountedServiceAmount + feeValue + tax);
  const total = Math.round(exact);
  const roundOff = round2(total - exact);

  // Wallet deduction calculation respecting admin wallet settings. The "wallet"
  // and "rewardWallet" payment methods pay in full from their own balance;
  // `useWallet` lets the main wallet top up another method (cod, say).
  let walletDeduction = 0;
  const combinable = offerSettings.walletCombinableWithOffers !== false || discount === 0;
  const maxPct = offerSettings.maxWalletUsagePercent ?? 100;
  const maxByPolicy = Math.floor((total * maxPct) / 100);

  if (paymentMethod === 'wallet' || paymentMethod === 'rewardWallet') {
    const balance = paymentMethod === 'rewardWallet' ? rewardWalletBalance : walletBalance;
    if (combinable && maxByPolicy >= total && balance >= total) {
      walletDeduction = total;
    } else {
      walletDeduction = Math.min(Math.max(0, balance), maxByPolicy, total);
    }
  } else if (useWallet && combinable && walletBalance > 0) {
    walletDeduction = Math.min(Math.floor(walletBalance), maxByPolicy, total);
  }

  const finalPayable = Math.max(0, total - walletDeduction);

  return {
    subtotal,
    eligibleAmount,
    discount,
    discountedServiceAmount,
    offerCode: offer?.code ?? '',
    offerName: offer?.name ?? offer?.code ?? '',
    offerId: offer?.offerId ?? null,
    offerType: offer?.offerType ?? '',
    autoApplied: Boolean(offer?.autoApplied),
    appliedOffers: offer?.appliedOffers ?? (offer?.offerId ? [offer] : []),
    platformFee,
    pickupFee,
    pickupDiscount,
    deliveryFee,
    deliveryDiscount,
    freeDeliveryAbove,
    tax,
    gst: {
      enabled: gst.enabled,
      serviceRate,
      feeRate,
      sac: gst.sac,
      serviceTaxable: discountedServiceAmount,
      feeTaxable: feeValue,
      serviceCgst: serviceHalf,
      serviceSgst: serviceHalf,
      feeCgst: feeHalf,
      feeSgst: feeHalf,
      // Copied onto the order so its invoice never changes later.
      seller: gst.enabled
        ? { legalName: gst.legalName, gstin: gst.gstin, address: gst.address, state: gst.state }
        : undefined,
    },
    roundOff,
    total,
    walletDeduction,
    finalPayable,
  };
}

/**
 * What one trip pays an independent (platform) driver: the base fee plus
 * whatever distance goes beyond the included stretch, less the platform's
 * commission and its GST.
 */
function driverPay(billing, type, distanceKm) {
  const { driver, driverPayout, gst } = billing;
  const rate = driverPayout?.[type];
  // A rate card that was never configured (no base fee, no included distance,
  // no per-km rate) falls back to the old flat per-km field, so settings saved
  // before the tiered formula existed still pay what they always paid.
  const configured = rate && (rate.baseFee || rate.includedKm || rate.perKmAfter);
  const { baseFee, includedKm, perKmAfter, amount: gross } = configured
    ? tieredFee(rate, distanceKm)
    : { baseFee: 0, includedKm: 0, perKmAfter: driver[`${type}PerKm`] ?? 0, amount: round2(distanceKm * (driver[`${type}PerKm`] ?? 0)) };
  const commission = round2((gross * driver.commissionRate) / 100);
  const commissionGstRate = gst.enabled && commission > 0 ? gst.feeRate : 0;
  const commissionGst = round2((commission * commissionGstRate) / 100);
  return {
    payer: 'platform',
    baseFee,
    includedKm,
    perKmAfter,
    perKm: perKmAfter,
    gross,
    commissionRate: driver.commissionRate,
    commission,
    commissionGstRate,
    commissionGst,
    net: round2(gross - commission - commissionGst),
  };
}

/**
 * What a seller's own driver earns for a trip, by the seller's own rate card.
 * The platform takes no commission on this: the seller pays their driver
 * outside the app, and this is only what the figure is worked out to be.
 */
function sellerDriverPay(driverPricing, type, distanceKm) {
  const rate = driverPricing?.[type];
  const { baseFee, includedKm, perKmAfter, amount: gross } = tieredFee(rate, distanceKm);
  return {
    payer: 'seller',
    baseFee,
    includedKm,
    perKmAfter,
    perKm: perKmAfter,
    gross,
    commissionRate: 0,
    commission: 0,
    commissionGstRate: 0,
    commissionGst: 0,
    net: gross,
  };
}

export { round2, halfTax, offerDiscount, bestOffer, computeBill, tieredFee, driverPay, sellerDriverPay };
