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
 */
const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const DirectPaymentDetails = ({ sellerBreakdowns = [], utr, onUtrChange }) => {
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
          Pay the seller using the QR / UPI / bank details below, then place your order.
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
              <div className="flex flex-col items-center gap-1">
                <img src={d.qrImage} alt="Seller payment QR" className="w-44 h-44 object-contain rounded-xl bg-white border border-slate-200" />
                <p className="text-[10px] font-bold text-slate-500 flex items-center gap-1"><QrCode size={12} /> Scan with any UPI app</p>
              </div>
            )}

            {d?.upiId && (
              <div className="flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1"><Smartphone size={11} /> UPI ID</p>
                  <p className="text-sm font-bold text-slate-900 truncate">{d.upiId}</p>
                </div>
                <button type="button" onClick={() => copy(d.upiId)} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" title="Copy UPI ID"><Copy size={14} /></button>
              </div>
            )}

            {d?.accountNumber && d?.ifsc && (
              <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 space-y-1">
                <p className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1"><Landmark size={11} /> Bank Transfer</p>
                {d.accountHolderName && <p className="text-xs text-slate-600">Name: <b className="text-slate-900">{d.accountHolderName}</b></p>}
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">A/c No: <b className="text-slate-900 font-mono">{d.accountNumber}</b></p>
                  <button type="button" onClick={() => copy(d.accountNumber)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500" title="Copy account number"><Copy size={13} /></button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">IFSC: <b className="text-slate-900 font-mono">{d.ifsc}</b></p>
                  <button type="button" onClick={() => copy(d.ifsc)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500" title="Copy IFSC"><Copy size={13} /></button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      <div className="space-y-1">
        <label className="text-[11px] font-black text-slate-500 uppercase tracking-wider">UTR / Transaction ID (optional)</label>
        <input
          value={utr}
          onChange={(e) => onUtrChange(e.target.value.slice(0, 60))}
          placeholder="e.g. 412345678901"
          className="w-full px-4 py-3 rounded-xl ring-1 ring-slate-200 focus:ring-2 focus:ring-emerald-500/30 text-sm font-semibold outline-none"
        />
        <p className="text-[10px] text-slate-400">Helps the seller verify your payment faster.</p>
      </div>
    </div>
  );
};

export default DirectPaymentDetails;
