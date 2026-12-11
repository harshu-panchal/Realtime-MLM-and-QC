// @ts-nocheck
import React from "react";
import { Wallet, Gift } from "lucide-react";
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
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-8 w-8 shrink-0 rounded-full bg-brand-50 flex items-center justify-center">
            <Icon size={16} className="text-primary" />
          </div>
          <div className="min-w-0">
            <h3 className="font-black text-slate-800 text-sm tracking-tight uppercase truncate">
              {title}
            </h3>
            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">
              Available: ₹{Number(balance || 0).toFixed(4)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggle}
          disabled={!hasBalance && !enabled}
          className={`w-12 h-6 shrink-0 rounded-full transition-all duration-300 relative flex items-center px-1 disabled:opacity-50 ${
            enabled ? "bg-primary" : "bg-slate-200"
          }`}>
          <motion.div
            animate={{ x: enabled ? 24 : 0 }}
            className="h-4 w-4 rounded-full bg-white shadow-sm"
          />
        </button>
      </div>
      {enabled && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          className="pt-2 mt-2">
          <div className="flex justify-between items-center bg-brand-50/50 p-2 rounded-xl">
            <span className="text-[11px] font-bold text-slate-600 uppercase">
              Amount to be used
            </span>
            <span className="text-[13px] font-black text-primary">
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
      <motion.div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100 overflow-hidden relative space-y-2">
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
      <motion.div className="bg-white rounded-2xl p-4 shadow-sm border border-slate-100">
        <h3 className="font-black text-slate-800 mb-4 uppercase text-sm tracking-widest">
          Payment Method
        </h3>
        <div className="space-y-2">
          {paymentMethods.map((method) => {
            const Icon = method.icon;
            return (
              <button
                key={method.id}
                onClick={() => onSelectPayment(method.id)}
                className={`w-full p-3 rounded-xl border-2 transition-all flex items-center gap-3 ${
                  selectedPayment === method.id
                    ? "border-primary bg-brand-50"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}>
                <div
                  className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center ${
                    selectedPayment === method.id ? "bg-brand-100" : "bg-slate-100"
                  }`}>
                  <Icon
                    size={18}
                    className={
                      selectedPayment === method.id ? "text-primary" : "text-slate-600"
                    }
                  />
                </div>
                <div className="flex-1 min-w-0 text-left">
                  <p
                    className={`font-bold text-sm ${
                      selectedPayment === method.id ? "text-primary" : "text-slate-800"
                    }`}>
                    {method.label}
                  </p>
                  <p className="text-xs text-slate-500">{method.sublabel}</p>
                </div>
                <div
                  className={`h-5 w-5 shrink-0 rounded-full border-2 flex items-center justify-center ${
                    selectedPayment === method.id ? "border-primary" : "border-slate-300"
                  }`}>
                  {selectedPayment === method.id && (
                    <div className="h-3 w-3 rounded-full bg-primary" />
                  )}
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
