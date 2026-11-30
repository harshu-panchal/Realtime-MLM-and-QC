import React, { useEffect, useState } from "react";
import { Copy, QrCode, Landmark, Smartphone } from "lucide-react";
import { customerApi } from "../../../services/customerApi";

/**
 * Checkout: "Pay to Seller" — shows the payment details (QR / UPI / bank) of the
 * seller(s) in this cart, straight from the DB. The customer pays the seller
 * directly and enters the UTR / transaction ID (optional) for the seller to verify.
 *
 * Props:
 *   sellerBreakdowns – [{ sellerId, breakdown: { grandTotal } }] from checkout preview
 *   utr / onUtrChange
 *   method / onMethodChange  – "qr" | "upi" | "bank" (customer selects exactly one)
 */
const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// Radio dot shown on each payment option
const Radio = ({ checked }) => (
  <span className={`h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 ${checked ? "border-emerald-600" : "border-slate-300"}`}>
    {checked && <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />}
  </span>
);

const DirectPaymentDetails = ({ sellerBreakdowns = [], utr, onUtrChange, method, onMethodChange }) => {
  const [details, setDetails] = useState({});
  const [loading, setLoading] = useState(false);
  const sellerKey = sellerBreakdowns.map((s) => String(s.sellerId)).join(",");

  useEffect(() => {
    const ids = [...new Set(sellerBreakdowns.map((s) => String(s.sellerId)).filter(Boolean))];
    if (!ids.length) { setDetails({}); return undefined; }
    let cancelled = false;
    setLoading(true);
    Promise.all(
      ids.map((id) =>
        customerApi.getSellerPaymentDetails(id)
          .then((res) => [id, res.data?.result || null])
          .catch(() => [id, null]),
      ),
    ).then((rows) => {
      if (!cancelled) setDetails(Object.fromEntries(rows));
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [sellerKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = (text) => {
    try { navigator.clipboard?.writeText(text); } catch { /* ignore */ }
  };

  if (!sellerBreakdowns.length) return null;
  const multi = sellerBreakdowns.length > 1;

  return (
    <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-4">
      <div>
        <h3 className="font-black text-slate-800">Pay to Seller</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Select one option below (QR, UPI or Bank), pay the seller, enter the UTR, then place your order.
          {multi ? " Your cart has items from more than one shop — pay each shop its own amount." : ""}
        </p>
      </div>

      {loading && <p className="text-xs font-semibold text-slate-400">Loading payment details...</p>}

      {sellerBreakdowns.map((s) => {
        const d = details[String(s.sellerId)];
        const hasAny = d && (d.qrImage || d.upiId || (d.accountNumber && d.ifsc));
        return (
          <div key={String(s.sellerId)} className="rounded-2xl border border-slate-100 bg-slate-50/60 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-black text-slate-900 truncate">{d?.shopName || "Seller"}</p>
              <p className="text-sm font-black text-emerald-700 shrink-0">Pay {inr(s.breakdown?.grandTotal)}</p>
            </div>

            {!loading && !hasAny && (
              <p className="text-xs font-bold text-rose-600">This shop has not added payment details yet. You cannot place this order right now.</p>
            )}

            {d?.qrImage && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => onMethodChange("qr")}
                onKeyDown={(e) => e.key === "Enter" && onMethodChange("qr")}
                className={`rounded-xl border-2 p-3 cursor-pointer transition-all ${method === "qr" ? "border-emerald-500 bg-emerald-50/60" : "border-slate-200 bg-white"}`}
              >
                <div className="flex items-center gap-2 mb-2">
                  <Radio checked={method === "qr"} />
                  <p className="text-xs font-black text-slate-800 flex items-center gap-1"><QrCode size={13} /> Pay by QR</p>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <img src={d.qrImage} alt="Seller payment QR" className="w-44 h-44 object-contain rounded-xl bg-white border border-slate-200" />
                  <p className="text-[10px] font-bold text-slate-500">Scan with any UPI app</p>
                </div>
              </div>
            )}

            {d?.upiId && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => onMethodChange("upi")}
                onKeyDown={(e) => e.key === "Enter" && onMethodChange("upi")}
                className={`flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 cursor-pointer transition-all ${method === "upi" ? "border-emerald-500 bg-emerald-50/60" : "border-slate-200 bg-white"}`}
              >
                <Radio checked={method === "upi"} />
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1"><Smartphone size={11} /> UPI ID</p>
                  <p className="text-sm font-bold text-slate-900 truncate">{d.upiId}</p>
                </div>
                <button type="button" onClick={(e) => { e.stopPropagation(); copy(d.upiId); }} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" title="Copy UPI ID"><Copy size={14} /></button>
              </div>
            )}

            {d?.accountNumber && d?.ifsc && (
              <div
                role="button"
                tabIndex={0}
                onClick={() => onMethodChange("bank")}
                onKeyDown={(e) => e.key === "Enter" && onMethodChange("bank")}
                className={`rounded-xl border-2 px-3 py-2 space-y-1 cursor-pointer transition-all ${method === "bank" ? "border-emerald-500 bg-emerald-50/60" : "border-slate-200 bg-white"}`}
              >
                <div className="flex items-center gap-2">
                  <Radio checked={method === "bank"} />
                  <p className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1"><Landmark size={11} /> Bank Transfer</p>
                </div>
                {d.accountHolderName && <p className="text-xs text-slate-600">Name: <b className="text-slate-900">{d.accountHolderName}</b></p>}
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">A/c No: <b className="text-slate-900 font-mono">{d.accountNumber}</b></p>
                  <button type="button" onClick={(e) => { e.stopPropagation(); copy(d.accountNumber); }} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500" title="Copy account number"><Copy size={13} /></button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">IFSC: <b className="text-slate-900 font-mono">{d.ifsc}</b></p>
                  <button type="button" onClick={(e) => { e.stopPropagation(); copy(d.ifsc); }} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500" title="Copy IFSC"><Copy size={13} /></button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      <div className="space-y-1">
        <label className="text-[11px] font-black text-slate-500 uppercase tracking-wider">UTR / Transaction ID <span className="text-rose-500">*</span></label>
        <input
          value={utr}
          onChange={(e) => onUtrChange(e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 30))}
          placeholder="e.g. 412345678901"
          className="w-full px-4 py-3 rounded-xl ring-1 ring-slate-200 focus:ring-2 focus:ring-emerald-500/30 text-sm font-semibold outline-none"
        />
        <p className="text-[10px] text-slate-400">Required. Select how you paid above, pay the seller, then enter the UTR / transaction ID from your payment app.</p>
      </div>
    </div>
  );
};

export default DirectPaymentDetails;
