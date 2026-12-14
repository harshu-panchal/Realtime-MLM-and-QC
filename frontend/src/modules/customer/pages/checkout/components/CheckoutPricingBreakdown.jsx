// @ts-nocheck
import React from "react";
import { Tag, Heart, Wallet, ClipboardList, ShieldCheck, ShoppingCart, Truck, Layers, Percent } from "lucide-react";
import { motion } from "framer-motion";

/**
 * CheckoutPricingBreakdown
 *
 * Props:
 *   pricingPreview    – breakdown object from the preview API (or null)
 *   isPreviewLoading  – boolean
 *   selectedTip       – number
 *   onSelectTip       – (value) => void
 *   tipAmounts        – array of { value, label }
 *   walletAmountToUse – number
 *   finalAmountToPay  – number
 *   cartTotal         – number (fallback when preview is loading)
 *   selectedCoupon    – coupon object or null
 *   discountAmount    – number
 */
const CheckoutPricingBreakdown = React.memo(function CheckoutPricingBreakdown({
  pricingPreview,
  isPreviewLoading,
  selectedTip,
  onSelectTip,
  tipAmounts,
  walletAmountToUse,
  finalAmountToPay,
  cartTotal,
  selectedCoupon,
  discountAmount,
}) {
  const deliveryFee = pricingPreview?.deliveryFeeCharged || 0;
  const handlingFee = pricingPreview?.handlingFeeCharged || 0;
  const tipAmount = pricingPreview?.tipTotal || selectedTip || 0;
  const taxAmount = pricingPreview?.taxTotal || 0;

  const distanceLabel =
    pricingPreview && typeof pricingPreview.distanceKmActual === "number"
      ? ` (${pricingPreview.distanceKmActual.toFixed(2)} km)`
      : "";
  const rows = [
    { label: "Item Total", value: pricingPreview?.productSubtotal ?? cartTotal, Icon: ShoppingCart },
    { label: "Delivery Fee", extra: distanceLabel, value: deliveryFee, Icon: Truck },
    { label: "Handling Fee", value: handlingFee, Icon: Layers },
    { label: "Tax", value: taxAmount, Icon: Percent },
  ];

  return (
    <>
      {/* Tip for Partner (hidden for takeaway — no delivery partner) */}
      {tipAmounts.length > 0 && (
      <motion.div className="bg-gradient-to-r from-pink-50 to-violet-50 rounded-2xl p-3 sm:p-4 border border-pink-100">
        <div className="flex items-center gap-2 mb-1">
          <Heart size={20} className="text-slate-700" />
          <h3 className="font-bold text-slate-900 text-sm sm:text-base">Tip your delivery partner</h3>
        </div>
        <p className="text-[11px] text-slate-500 mb-2.5">100% of the tip goes to them</p>
        <div className="grid grid-cols-4 gap-2">
          {tipAmounts.map((tip) => (
            <button
              key={tip.value}
              onClick={() => onSelectTip(tip.value)}
              className={`py-2 rounded-xl border transition-all font-bold text-xs sm:text-sm whitespace-nowrap ${
                selectedTip === tip.value
                  ? "border-blue-500 bg-sky-50 text-slate-900 ring-1 ring-blue-500"
                  : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"
              }`}>
              {tip.label}
            </button>
          ))}
        </div>
      </motion.div>
      )}

      {/* Bill Details */}
      <motion.div className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm border border-sky-100">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <ClipboardList size={22} className="text-blue-600 shrink-0" />
            <h3 className="font-black text-slate-900 text-sm sm:text-base uppercase">
              Order Summary
            </h3>
          </div>
          {finalAmountToPay !== 0 && (
            <span className="flex items-center gap-1 text-[9px] sm:text-[10px] font-semibold text-slate-600 uppercase shrink-0">
              <ShieldCheck size={15} className="text-blue-600" />
              Safe &amp; Secure Payment
            </span>
          )}
        </div>

        <div className="space-y-2">
          {rows.map(({ label, extra, value, Icon }) => (
            <div key={label} className="flex justify-between items-center gap-2 px-1">
              <span className="flex items-center gap-3 text-slate-700 font-medium text-xs sm:text-[13px] uppercase min-w-0">
                <Icon size={16} className="text-blue-600 shrink-0" />
                <span className="truncate">
                  {label}
                  {extra && <span className="normal-case text-slate-500">{extra}</span>}
                </span>
              </span>
              <span className="font-semibold text-slate-900 text-xs sm:text-sm shrink-0">₹{value}</span>
            </div>
          ))}
          {pricingPreview &&
            typeof pricingPreview.distanceKmActual === "number" &&
            typeof pricingPreview.distanceKmRounded === "number" &&
            (pricingPreview.distanceKmRounded ||
              pricingPreview?.snapshots?.deliverySettings?.deliveryPricingMode ||
              pricingPreview?.snapshots?.deliverySettings?.pricingMode) && (
              <div className="pl-8 pr-1 flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-400">
                <span>
                  {pricingPreview.distanceKmRounded
                    ? `Billed ${pricingPreview.distanceKmRounded.toFixed(2)} km`
                    : ""}
                </span>
                <span className="uppercase tracking-wider">
                  {pricingPreview?.snapshots?.deliverySettings?.deliveryPricingMode ||
                    pricingPreview?.snapshots?.deliverySettings?.pricingMode ||
                    ""}
                </span>
              </div>
            )}

          {selectedCoupon && (
            <motion.div
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex justify-between items-center px-3 py-2 bg-emerald-50 rounded-xl border border-emerald-100">
              <span className="text-emerald-700 font-bold text-xs flex items-center gap-2 uppercase">
                <Tag size={14} />
                Coupon Reserved
              </span>
              <span className="font-black text-emerald-700 text-sm">-₹{discountAmount}</span>
            </motion.div>
          )}

          {tipAmount > 0 && (
            <div className="flex justify-between items-center px-3 py-2 bg-pink-50 rounded-xl border border-pink-100">
              <span className="text-pink-600 font-bold text-xs flex items-center gap-2">
                <Heart size={14} className="fill-pink-500" />
                Partner Support
              </span>
              <span className="font-black text-pink-600 text-sm">₹{tipAmount}</span>
            </div>
          )}

          {walletAmountToUse > 0 && (
            <motion.div
              initial={{ opacity: 0, x: -5 }}
              animate={{ opacity: 1, x: 0 }}
              className="flex justify-between items-center px-3 py-2 bg-sky-50 rounded-xl border border-sky-100">
              <span className="text-blue-700 font-bold text-[11px] flex items-center gap-2 uppercase">
                <Wallet size={14} />
                Wallet Applied
              </span>
              <span className="font-black text-blue-700 text-sm">-₹{Number(walletAmountToUse || 0).toFixed(4)}</span>
            </motion.div>
          )}

          <div className="mt-2 pt-2.5 border-t border-slate-100">
            <div className="flex justify-between items-center gap-3 px-3 py-2.5 rounded-xl bg-sky-50 border border-sky-100">
              <div className="flex items-center gap-3 min-w-0">
                <Wallet size={22} className="text-blue-600 shrink-0" />
                <div className="min-w-0">
                  <span className="block font-black text-slate-900 text-sm sm:text-base uppercase">
                    {finalAmountToPay === 0 ? "Fully Covered" : "Total Payable"}
                  </span>
                  {finalAmountToPay === 0 && (
                    <span className="block text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                      Paid via Wallet
                    </span>
                  )}
                </div>
              </div>
              <span className="font-black text-blue-600 text-xl sm:text-2xl shrink-0">
                {isPreviewLoading ? "Calculating..." : `₹${Math.ceil(finalAmountToPay)}`}
              </span>
            </div>
          </div>
        </div>
      </motion.div>
    </>
  );
});

export default CheckoutPricingBreakdown;
