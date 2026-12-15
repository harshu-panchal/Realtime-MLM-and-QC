// @ts-nocheck
/* eslint-disable react/prop-types */
import React from "react";
import { Check, Contact2, Users, User, Phone, MapPin, Pencil, LocateFixed, ChevronRight } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/**
 * CheckoutAddressSection
 *
 * Props:
 *   currentAddress       – the active delivery address object
 *   savedRecipient       – "order for someone else" recipient object or null
 *   savedAddresses       – array of saved addresses from LocationContext
 *   onSelectAddress      – () => void  — opens the address-selection modal
 *   onEditAddress        – () => void  — opens the edit-address modal
 *   onUseCurrentLocation – () => void  — triggers live-location detection
 *
 * Internal state for the "order for someone else" form is kept here because
 * it is purely presentational; the parent only needs the saved result.
 */
const CheckoutAddressSection = React.memo(function CheckoutAddressSection(
  // eslint-disable-next-line react/prop-types
  {
    currentAddress,
    savedRecipient,
    savedAddresses,
    onSelectAddress,
    onEditAddress,
    onUseCurrentLocation,
    // Extra props forwarded from CheckoutPage that the section needs
    isFetchingLocation,
    showRecipientForm,
    onToggleRecipientForm,
    recipientData,
    onRecipientDataChange,
    onSaveRecipient,
    onRemoveRecipient,
    displayName,
    displayPhone,
    displayAddress,
  }) {
  return (
    <>
      {/* "Order for someone else" */}
      <motion.div className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm border border-sky-100">
        <div className="flex justify-between items-center gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Users size={22} className="text-blue-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-sm sm:text-base leading-tight">Ordering for someone</h3>
              {!savedRecipient && !showRecipientForm && (
                <p className="text-[11px] text-slate-500 font-medium">Ordering for someone else?</p>
              )}
            </div>
          </div>
          <button
            onClick={onToggleRecipientForm}
            className="text-blue-600 text-xs sm:text-sm font-bold hover:underline shrink-0">
            {showRecipientForm
              ? "Close"
              : savedRecipient
                ? "Change details"
                : "Add details"}
          </button>
        </div>

        {/* Saved recipient card */}
        {savedRecipient && !showRecipientForm && (
          <div className="mt-3 p-3 bg-sky-50/70 border border-sky-200 rounded-xl flex items-start justify-between gap-3">
            <div className="space-y-1.5 min-w-0 text-xs sm:text-sm text-slate-800">
              <p className="flex items-center gap-2.5 min-w-0">
                <User size={15} className="text-blue-600 shrink-0" />
                <span className="font-semibold truncate">{savedRecipient.name}</span>
              </p>
              <p className="flex items-center gap-2.5 min-w-0">
                <Phone size={15} className="text-blue-600 shrink-0" />
                <span className="truncate">{savedRecipient.phone}</span>
              </p>
              <p className="flex items-start gap-2.5 min-w-0">
                <MapPin size={15} className="text-blue-600 shrink-0 mt-0.5" />
                <span className="leading-snug break-words">
                  {savedRecipient.completeAddress}
                  {savedRecipient.landmark && `, ${savedRecipient.landmark}`}
                  {savedRecipient.pincode && ` - ${savedRecipient.pincode}`}
                </span>
              </p>
            </div>
            <button
              onClick={onRemoveRecipient}
              className="text-red-500 text-xs font-bold hover:underline shrink-0 self-stretch border-l border-sky-200 pl-3">
              Remove
            </button>
          </div>
        )}

        {/* Recipient form */}
        <AnimatePresence>
          {showRecipientForm && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.3, ease: "easeInOut" }}
              className="overflow-hidden mt-3">
              <div className="bg-sky-50/50 rounded-xl p-3 sm:p-4 border border-sky-100 space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-800 mb-3">
                    Enter delivery address details
                  </h4>
                  <div className="space-y-3">
                    <Input
                      placeholder="Enter complete address*"
                      value={recipientData.completeAddress}
                      onChange={(e) =>
                        onRecipientDataChange({ ...recipientData, completeAddress: e.target.value })
                      }
                      className="h-11 rounded-xl border-slate-200 bg-white focus:ring-primary focus:border-primary text-sm"
                    />
                    <Input
                      placeholder="Find landmark (optional)"
                      value={recipientData.landmark}
                      onChange={(e) =>
                        onRecipientDataChange({ ...recipientData, landmark: e.target.value })
                      }
                      className="h-11 rounded-xl border-slate-200 bg-white focus:ring-primary focus:border-primary text-sm"
                    />
                    <Input
                      placeholder="Enter pin code (optional)"
                      value={recipientData.pincode}
                      onChange={(e) =>
                        onRecipientDataChange({ ...recipientData, pincode: e.target.value })
                      }
                      className="h-11 rounded-xl border-slate-200 bg-white focus:ring-primary focus:border-primary text-sm"
                    />
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-bold text-slate-800 mb-1">
                    Enter receiver details
                  </h4>
                  <p className="text-[10px] text-slate-400 mb-3 font-medium">
                    We&apos;ll contact receiver to get the exact delivery address
                  </p>
                  <div className="space-y-3">
                    <Input
                      placeholder="Receiver's name*"
                      value={recipientData.name}
                      onChange={(e) =>
                        onRecipientDataChange({ ...recipientData, name: e.target.value })
                      }
                      className="h-11 rounded-xl border-slate-200 bg-white focus:ring-primary focus:border-primary text-sm"
                    />
                    <div className="relative">
                      <Input
                        type="tel"
                        maxLength={10}
                        placeholder="Receiver's phone number*"
                        value={recipientData.phone}
                        onChange={(e) => {
                          const val = e.target.value.replace(/\D/g, "").slice(0, 10);
                          onRecipientDataChange({ ...recipientData, phone: val });
                        }}
                        className="h-11 rounded-xl border-slate-200 bg-white focus:ring-primary focus:border-primary text-sm pr-10"
                      />
                      <Contact2
                        size={18}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                    </div>
                  </div>
                </div>

                <Button
                  onClick={onSaveRecipient}
                  className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl">
                  Save address
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Delivery address */}
      <motion.div className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm border border-sky-100 space-y-2.5">
        <div className="flex items-center gap-2">
          <MapPin size={22} className="text-blue-600 fill-blue-600/15 shrink-0" />
          <div>
            <h3 className="font-bold text-slate-900 text-sm sm:text-base leading-tight">Delivery Address</h3>
            <p className="text-[11px] text-slate-500">Select or edit your saved address</p>
          </div>
        </div>

        {/* Active address card */}
        <div className="rounded-xl p-3 border border-blue-300 bg-sky-50/70">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 h-5 w-5 rounded-full border-2 border-blue-600 flex items-center justify-center shrink-0">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
            </span>
            <div className="flex-1 min-w-0">
              <h4 className="font-bold text-slate-900 text-sm break-words">{displayName}</h4>
              {displayPhone && <p className="text-xs text-slate-600 font-medium mt-0.5">{displayPhone}</p>}
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed break-words">{displayAddress}</p>
            </div>
            <div className="flex items-center gap-2 sm:gap-3 shrink-0 self-center">
              <button
                onClick={(e) => { e.stopPropagation(); onEditAddress(); }}
                className="flex items-center gap-1 text-blue-600 text-xs font-bold hover:underline">
                <Pencil size={13} />
                Edit
              </button>
              <span className="h-5 w-px bg-sky-200" />
              <button
                onClick={(e) => { e.stopPropagation(); onSelectAddress(); }}
                className="text-blue-600 text-xs font-bold hover:underline">
                Change
              </button>
            </div>
          </div>
        </div>

        {/* Use current location */}
        <button
          type="button"
          onClick={onUseCurrentLocation}
          disabled={isFetchingLocation}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-50 transition-colors disabled:opacity-60">
          <LocateFixed size={20} className="text-blue-600 shrink-0" />
          <span className="flex-1 text-left">
            {isFetchingLocation ? "Detecting live location..." : "Use current live location"}
          </span>
          <ChevronRight size={18} className="text-slate-500 shrink-0" />
        </button>

        {/* Confirmation banner */}
        <motion.div className="rounded-xl bg-emerald-50 border border-emerald-100 px-3 py-2.5 flex items-center gap-3">
          <span className="h-6 w-6 rounded-full bg-emerald-500 flex items-center justify-center shrink-0">
            <Check size={14} className="text-white stroke-[3]" />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-xs sm:text-[13px] font-semibold text-slate-800">
              Delivery address confirmed
            </p>
            <p className="text-[10px] sm:text-[11px] font-medium text-slate-500">
              We&apos;ll deliver to the address you&apos;ve entered above.
            </p>
          </div>
        </motion.div>
      </motion.div>
    </>
  );
});

export default CheckoutAddressSection;
