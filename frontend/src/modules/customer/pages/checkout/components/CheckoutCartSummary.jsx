// @ts-nocheck
import React from "react";
import { Plus, Minus, Heart } from "lucide-react";
import { applyCloudinaryTransform } from "@/core/utils/imageUtils";

/**
 * CheckoutCartSummary
 *
 * Props:
 *   cart              – array of cart items
 *   onUpdateQuantity  – (id, delta, variantSku) => void
 *   onRemoveFromCart  – (id, variantSku) => void
 *   onMoveToWishlist  – (item) => void
 *   showAll           – boolean (currently unused — all items shown)
 *   onToggleShowAll   – () => void
 */
const CheckoutCartSummary = React.memo(function CheckoutCartSummary({
  cart,
  onUpdateQuantity,
  onRemoveFromCart,
  onMoveToWishlist,
}) {
  return (
    <div className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm border border-sky-100 space-y-3">
      {cart.map((item) => {
        const mrp = Number(item.price || 0);
        const sale = Number(item.salePrice || 0);
        const qty = Math.max(0, Number(item.quantity || 0));
        const hasDiscount =
          Number.isFinite(mrp) &&
          Number.isFinite(sale) &&
          sale > 0 &&
          sale < mrp;
        const unit = hasDiscount ? sale : mrp;
        const total = Math.round(unit * qty);
        const totalMrp = Math.round(mrp * qty);
        return (
          <div
            key={`${item.id}::${String(item.variantSku || "").trim()}`}
            className="flex items-start gap-3 pb-3 border-b border-slate-100 last:border-0 last:pb-0">
            <div className="h-20 w-24 sm:h-24 sm:w-28 rounded-lg overflow-hidden bg-slate-50 flex-shrink-0">
              <img
                src={applyCloudinaryTransform(item.image)}
                alt={item.name}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-bold text-slate-900 text-sm sm:text-base leading-tight line-clamp-2 break-words">{item.name}</h4>
              {(item.variantName || item.variantSku) && (
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {item.variantName || item.variantSku}
                </p>
              )}
              <div className="flex items-baseline gap-1.5 mt-1">
                <p className="text-base sm:text-lg font-black text-blue-600">₹{total}</p>
                {hasDiscount && (
                  <p className="text-[11px] font-bold text-slate-400 line-through">
                    ₹{totalMrp}
                  </p>
                )}
              </div>
              <button
                onClick={() => onMoveToWishlist(item)}
                className="mt-1 flex items-center gap-1.5 text-xs text-slate-600 hover:text-blue-600 transition-colors">
                <Heart size={14} className="text-blue-500" />
                Move to Wishlist
              </button>
            </div>
            <div className="flex items-center gap-1 sm:gap-2 border border-sky-200 bg-sky-50 rounded-lg px-1 py-1 shrink-0">
              <button
                onClick={() => {
                  const productId = item.id || item._id;
                  return item.quantity > 1
                    ? onUpdateQuantity(productId, -1, item.variantSku)
                    : onRemoveFromCart(productId, item.variantSku);
                }}
                className="text-blue-600 p-1 hover:bg-sky-100 rounded transition-colors">
                <Minus size={15} strokeWidth={3} />
              </button>
              <span className="text-slate-900 font-bold min-w-[22px] text-center text-sm">
                {item.quantity}
              </span>
              <button
                onClick={() => onUpdateQuantity(item.id || item._id, 1, item.variantSku)}
                className="text-blue-600 p-1 hover:bg-sky-100 rounded transition-colors">
                <Plus size={15} strokeWidth={3} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
});

export default CheckoutCartSummary;
