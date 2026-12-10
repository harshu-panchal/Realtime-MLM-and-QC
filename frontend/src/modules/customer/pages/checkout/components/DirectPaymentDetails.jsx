import React, { useEffect, useRef, useState } from "react";
import { Copy, QrCode, Landmark, Smartphone, ImagePlus, X, Loader2, CheckCircle2 } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import axiosInstance from "@core/api/axios";
import { customerApi } from "../../../services/customerApi";

/**
 * Checkout: "Pay to Seller" — direct UPI payment to the seller (no payment gateway).
 * For every shop in the cart (details straight from the DB):
 *   1. "Pay ₹X" opens the customer's UPI app (GPay / PhonePe / BHIM ...) with the
 *      seller's UPI ID and the exact amount already filled in (UPI intent link).
 *      The seller's QR / UPI ID / bank details stay available as other ways to pay.
 *   2. After paying, the customer enters the UTR / transaction ID and uploads the
 *      payment screenshot. The seller checks these and approves / rejects.
 *
 * Props:
 *   sellerBreakdowns – [{ sellerId, breakdown: { grandTotal, walletAmount } }] from checkout preview
 *   walletAmount / groupTotal – wallet money used in this checkout and the checkout total
 *   method / onMethodChange   – "qr" | "upi" | "bank" (how the customer paid)
 *   proofs / onProofChange(sellerId, patch) – { [sellerId]: { utr, screenshot, uploading } }
 */
const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

// Amount the customer has to pay this shop = its total minus its share of the wallet money.
export const sellerPayableAmount = (seller, walletAmount = 0, groupTotal = 0) => {
  const grand = Number(seller?.breakdown?.grandTotal || 0);
  const ownWallet = Number(seller?.breakdown?.walletAmount || 0);
  const wallet = ownWallet > 0 ? ownWallet : groupTotal > 0 ? (grand / groupTotal) * Number(walletAmount || 0) : 0;
  return Math.max(0, Math.round((grand - wallet) * 100) / 100);
};

// UPI intent link: opens the UPI app with payee, amount and note pre-filled.
const buildUpiLink = ({ upiId, payeeName, amount, note }) =>
  `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName || "Seller")}&am=${Number(amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(note || "Order payment")}`;

const isCapacitorApp = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

// Android app built as a plain WebView wrapper (not Capacitor): opening a upi:// link in the
// page itself makes the wrapper show its "No Internet Connection" error page and the checkout
// is lost. There the link is opened from a hidden frame so the checkout page always stays.
const isWrapperWebView = () =>
  !isCapacitorApp() && /; wv\)/.test(typeof navigator !== "undefined" ? navigator.userAgent : "");

const openUpiLink = (link) => {
  if (isWrapperWebView()) {
    const frame = document.createElement("iframe");
    frame.style.display = "none";
    frame.src = link;
    document.body.appendChild(frame);
    setTimeout(() => frame.remove(), 3000);
    return;
  }
  window.location.href = link;
};

const isPhoneDevice = () => {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch { /* not a native app */ }
  return /Android|iPhone|iPad|iPod/i.test(typeof navigator !== "undefined" ? navigator.userAgent : "");
};

// Radio dot shown on each payment option
const Radio = ({ checked }) => (
  <span className={`h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 ${checked ? "border-emerald-600" : "border-slate-300"}`}>
    {checked && <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />}
  </span>
);

const DirectPaymentDetails = ({
  sellerBreakdowns = [],
  walletAmount = 0,
  groupTotal = 0,
  method,
  onMethodChange,
  proofs = {},
  onProofChange,
}) => {
  const [details, setDetails] = useState({});
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState({}); // { [sellerId]: message }
  // Pay button with QR / Bank selected: that option is shown big in a popup ({ sid, type, amount })
  const [payView, setPayView] = useState(null);
  const fileInputs = useRef({});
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

  const setSellerNotice = (sid, message) => setNotice((prev) => ({ ...prev, [sid]: message }));

  const handlePayWithUpi = (sid, d, amount) => {
    onMethodChange("upi");
    if (!isPhoneDevice()) {
      setSellerNotice(sid, "UPI apps open only on a phone. On a computer, scan the QR or pay to the UPI ID from your phone, then enter the UTR below.");
      return;
    }
    setSellerNotice(sid, "After paying in your UPI app, come back here, enter the UTR and upload the payment screenshot.");
    openUpiLink(buildUpiLink({ upiId: d.upiId, payeeName: d.shopName, amount, note: "Order payment" }));
    // UPI app did not open (page still on screen): tell the customer the other ways to pay.
    setTimeout(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        setSellerNotice(
          sid,
          `If your UPI app did not open: copy the UPI ID ${d.upiId} (copy button below) and pay ${inr(amount)} in any UPI app${d.qrImage ? ", or scan the QR" : ""}. Then come back, enter the UTR and upload the screenshot.`,
        );
      }
    }, 2500);
  };

  // Pay button: does what the customer selected — QR shows the seller's QR, Bank shows the
  // bank details, UPI ID opens the UPI app. Nothing selected: UPI app, else QR, else bank.
  const payTypeFor = (d) => {
    if (method === "qr" && d?.qrImage) return "qr";
    if (method === "bank" && d?.accountNumber && d?.ifsc) return "bank";
    if (method === "upi" && d?.upiId) return "upi";
    if (d?.upiId) return "upi";
    if (d?.qrImage) return "qr";
    if (d?.accountNumber && d?.ifsc) return "bank";
    return "";
  };

  const handlePayNow = (sid, d, amount) => {
    const type = payTypeFor(d);
    if (type === "upi") {
      handlePayWithUpi(sid, d, amount);
      return;
    }
    if (type === "qr" || type === "bank") {
      onMethodChange(type);
      setPayView({ sid, type, amount });
    }
  };

  const handleScreenshot = async (sid, file) => {
    if (!file) return;
    if (!String(file.type || "").startsWith("image/")) {
      setSellerNotice(sid, "Please upload an image (screenshot) of the payment.");
      return;
    }
    if (file.size > MAX_SCREENSHOT_BYTES) {
      setSellerNotice(sid, "Screenshot is too large. Please upload an image smaller than 5 MB.");
      return;
    }
    onProofChange(sid, { uploading: true });
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await axiosInstance.post("/media/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        timeout: 120000,
      });
      const url = res.data?.result?.url || res.data?.result?.secureUrl || "";
      if (!url) throw new Error("Upload failed");
      onProofChange(sid, { screenshot: url, uploading: false });
      setSellerNotice(sid, "");
    } catch {
      onProofChange(sid, { uploading: false });
      setSellerNotice(sid, "Screenshot upload failed. Please check your internet and try again.");
    }
  };

  if (!sellerBreakdowns.length) return null;
  const multi = sellerBreakdowns.length > 1;

  return (
    <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-4">
      <div>
        <h3 className="font-black text-slate-800">Pay to Seller</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          Pay the seller directly, then enter the UTR / Transaction ID and upload the payment screenshot.
          Your order is confirmed after the seller verifies the payment.
          {multi ? " Your cart has items from more than one shop — pay each shop its own amount." : ""}
        </p>
      </div>

      {loading && <p className="text-xs font-semibold text-slate-400">Loading payment details...</p>}

      {sellerBreakdowns.map((s) => {
        const sid = String(s.sellerId);
        const d = details[sid];
        const hasAny = d && (d.qrImage || d.upiId || (d.accountNumber && d.ifsc));
        const amount = sellerPayableAmount(s, walletAmount, groupTotal);
        const proof = proofs[sid] || {};
        return (
          <div key={sid} className="rounded-2xl border border-slate-100 bg-slate-50/60 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-black text-slate-900 truncate">{d?.shopName || "Seller"}</p>
              <p className="text-sm font-black text-emerald-700 shrink-0">Pay {inr(amount)}</p>
            </div>

            {!loading && !hasAny && (
              <p className="text-xs font-bold text-rose-600">This shop has not added payment details yet. You cannot place this order right now.</p>
            )}

            {hasAny && amount > 0 && (
              <button
                type="button"
                onClick={() => handlePayNow(sid, d, amount)}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-black text-sm py-3.5 shadow-sm transition-all"
              >
                {payTypeFor(d) === "qr" ? (
                  <><QrCode size={16} /> Pay {inr(amount)} by QR</>
                ) : payTypeFor(d) === "bank" ? (
                  <><Landmark size={16} /> Pay {inr(amount)} by Bank Transfer</>
                ) : (
                  <><Smartphone size={16} /> Pay {inr(amount)} with UPI App</>
                )}
              </button>
            )}

            {notice[sid] && <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{notice[sid]}</p>}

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
                  <p className="text-[10px] font-bold text-slate-500">Scan with any UPI app and pay {inr(amount)}</p>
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

            {/* Payment proof for this shop: UTR + screenshot */}
            <div className="space-y-1">
              <label className="text-[11px] font-black text-slate-500 uppercase tracking-wider">UTR / Transaction ID <span className="text-rose-500">*</span></label>
              <input
                value={proof.utr || ""}
                onChange={(e) => onProofChange(sid, { utr: e.target.value.replace(/[^A-Za-z0-9]/g, "").slice(0, 30) })}
                placeholder="e.g. 412345678901"
                inputMode="text"
                autoCapitalize="characters"
                className="w-full px-4 py-3 rounded-xl ring-1 ring-slate-200 focus:ring-2 focus:ring-emerald-500/30 bg-white text-sm font-semibold outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-black text-slate-500 uppercase tracking-wider">Payment Screenshot <span className="text-rose-500">*</span></label>
              <input
                ref={(el) => { fileInputs.current[sid] = el; }}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  handleScreenshot(sid, file);
                }}
              />
              {proof.screenshot ? (
                <div className="flex items-center gap-3 rounded-xl bg-white ring-1 ring-emerald-200 p-2">
                  <img src={proof.screenshot} alt="Payment screenshot" className="h-16 w-16 rounded-lg object-cover border border-slate-200 shrink-0" />
                  <p className="flex-1 min-w-0 text-xs font-bold text-emerald-700 flex items-center gap-1"><CheckCircle2 size={14} className="shrink-0" /> Screenshot uploaded</p>
                  <button type="button" onClick={() => onProofChange(sid, { screenshot: "" })} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500 shrink-0" title="Remove screenshot"><X size={14} /></button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!!proof.uploading}
                  onClick={() => fileInputs.current[sid]?.click()}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white py-3 text-xs font-bold text-slate-600 hover:border-emerald-400 disabled:opacity-60 transition-all"
                >
                  {proof.uploading ? (<><Loader2 size={14} className="animate-spin" /> Uploading...</>) : (<><ImagePlus size={14} /> Upload payment screenshot</>)}
                </button>
              )}
            </div>
          </div>
        );
      })}

      <p className="text-[10px] text-slate-400">
        Required: after paying, enter the UTR / Transaction ID from your payment app and upload the payment screenshot. The seller checks the payment and then confirms your order.
      </p>

      {/* Pay with the selected QR / Bank: shown big so the customer can pay with it */}
      {payView && (() => {
        const d = details[payView.sid] || {};
        return (
          <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/60 p-4" onClick={() => setPayView(null)}>
            <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl p-5 max-h-[90dvh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="min-w-0">
                  <p className="text-sm font-black text-slate-900 truncate">{d.shopName || "Seller"}</p>
                  <p className="text-xs font-black text-emerald-700">Pay {inr(payView.amount)}</p>
                </div>
                <button type="button" onClick={() => setPayView(null)} className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 shrink-0" title="Close"><X size={16} /></button>
              </div>

              {payView.type === "qr" && d.qrImage && (
                <div className="flex flex-col items-center gap-2">
                  <img src={d.qrImage} alt="Seller payment QR" className="w-full max-w-[280px] aspect-square object-contain rounded-2xl bg-white border border-slate-200" />
                  <p className="text-xs font-bold text-slate-600 text-center">Scan this QR with any UPI app (PhonePe, Google Pay, Paytm) and pay {inr(payView.amount)}.</p>
                </div>
              )}

              {payView.type === "bank" && (
                <div className="space-y-2">
                  {d.accountHolderName && <p className="text-sm text-slate-600">Name: <b className="text-slate-900">{d.accountHolderName}</b></p>}
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                    <p className="text-sm text-slate-600">A/c No: <b className="text-slate-900 font-mono">{d.accountNumber}</b></p>
                    <button type="button" onClick={() => copy(d.accountNumber)} className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500" title="Copy account number"><Copy size={14} /></button>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                    <p className="text-sm text-slate-600">IFSC: <b className="text-slate-900 font-mono">{d.ifsc}</b></p>
                    <button type="button" onClick={() => copy(d.ifsc)} className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500" title="Copy IFSC"><Copy size={14} /></button>
                  </div>
                  <p className="text-xs font-bold text-slate-600">Transfer {inr(payView.amount)} to this bank account from your bank app.</p>
                </div>
              )}

              <p className="mt-3 text-[11px] font-semibold text-amber-700 bg-amber-50 rounded-lg px-3 py-2">After paying, close this, enter the UTR / Transaction ID and upload the payment screenshot.</p>
              <button type="button" onClick={() => setPayView(null)} className="mt-3 w-full rounded-2xl bg-slate-900 hover:bg-black text-white font-black text-sm py-3 transition-all">Done</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default DirectPaymentDetails;
