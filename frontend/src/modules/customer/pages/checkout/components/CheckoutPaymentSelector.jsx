// @ts-nocheck
import React from "react";
import { Wallet, Gift, CreditCard } from "lucide-react";
import { motion } from "framer-motion";

/**
 * CheckoutPaymentSelector
 *
 * Props:
 *   paymentMethods  – array of { id, label, icon, sublabel }
 *   selectedPayment – string id of the currently selected method
 *   onSelectPayment – (id) => void
 *   useWallet       – boolean (main wallet: deposits)
 *   onToggleWallet  – () => void
 *   walletBalance   – number
 *   walletAmountToUse – number
 *   useRewardWallet – boolean (reward wallet: MLM income)
 *   onToggleRewardWallet – () => void
 *   rewardWalletBalance – number
 *   rewardAmountToUse – number
 */
function WalletToggle({ title, icon: Icon, balance, enabled, onToggle, amountToUse }) {
  const hasBalance = Number(balance || 0) > 0;
  return (
    <div className="py-1">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Icon size={22} className="text-blue-600 shrink-0" />
          <div className="min-w-0">
            <h3 className="font-bold text-slate-900 text-xs sm:text-sm uppercase truncate">
              {title}
            </h3>
            <p className="text-[11px] text-slate-600 font-medium">
              Available Balance : ₹{Number(balance || 0).toFixed(4)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="h-6 w-px bg-slate-300" />
          <button
            type="button"
            onClick={onToggle}
            disabled={!hasBalance && !enabled}
            className={`w-11 h-6 shrink-0 rounded-full transition-all duration-300 relative flex items-center px-1 disabled:opacity-50 ${
              enabled ? "bg-blue-600" : "bg-slate-300"
            }`}>
            <motion.div
              animate={{ x: enabled ? 20 : 0 }}
              className="h-4 w-4 rounded-full bg-white shadow-sm"
            />
          </button>
        </div>
      </div>
      {enabled && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          className="pt-2 mt-2">
          <div className="flex justify-between items-center bg-sky-50 p-2 rounded-xl">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Amount to be used
            </span>
            <span className="text-[13px] font-black text-blue-600">
              ₹{Number(amountToUse || 0).toFixed(4)}
            </span>
          </div>
        </motion.div>
      )}
    </div>
  );
}

const CheckoutPaymentSelector = React.memo(function CheckoutPaymentSelector({
  paymentMethods,
  selectedPayment,
  onSelectPayment,
  useWallet,
  onToggleWallet,
  walletBalance,
  walletAmountToUse,
  useRewardWallet,
  onToggleRewardWallet,
  rewardWalletBalance,
  rewardAmountToUse,
}) {
  return (
    <>
      {/* Wallet Section: Main Wallet (deposits) + Reward Wallet (MLM income) */}
      <motion.div className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm border border-sky-100 overflow-hidden relative space-y-2">
        <WalletToggle
          title="Use Main Wallet"
          icon={Wallet}
          balance={walletBalance}
          enabled={useWallet}
          onToggle={onToggleWallet}
          amountToUse={walletAmountToUse}
        />
        <div className="border-t border-slate-100" />
        <WalletToggle
          title="Use Reward Wallet"
          icon={Gift}
          balance={rewardWalletBalance}
          enabled={useRewardWallet}
          onToggle={onToggleRewardWallet}
          amountToUse={rewardAmountToUse}
        />
      </motion.div>

      {/* Payment Method */}
      <motion.div className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm border border-sky-100">
        <h3 className="flex items-center gap-2 font-black text-slate-900 mb-3 uppercase text-sm sm:text-base">
          <CreditCard size={22} className="text-blue-600 shrink-0" />
          Payment Method
        </h3>
        <div className="space-y-2">
          {paymentMethods.map((method) => {
            const Icon = method.icon;
            const active = selectedPayment === method.id;
            return (
              <button
                key={method.id}
                onClick={() => onSelectPayment(method.id)}
                className={`w-full px-3 py-2.5 rounded-xl border transition-all flex items-center gap-3 ${
                  active
                    ? "border-blue-400 bg-sky-50 ring-1 ring-blue-400"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}>
                <div
                  className={`h-5 w-5 shrink-0 rounded-full border-2 flex items-center justify-center ${
                    active ? "border-blue-600" : "border-slate-400"
                  }`}>
                  {active && (
                    <div className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                  )}
                </div>
                <Icon size={22} className="text-blue-600 shrink-0" />
                <div className="flex-1 min-w-0 text-left">
                  <p className="font-semibold text-xs sm:text-sm text-slate-900 break-words">
                    {method.label}
                  </p>
                  {method.sublabel && <p className="text-[11px] sm:text-xs text-slate-500">{method.sublabel}</p>}
                </div>
              </button>
            );
          })}
        </div>
      </motion.div>
    </>
  );
});

export default CheckoutPaymentSelector;
