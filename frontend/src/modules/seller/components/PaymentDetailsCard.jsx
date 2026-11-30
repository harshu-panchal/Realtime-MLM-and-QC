import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { QrCode, Landmark, Smartphone, Upload, Trash2 } from "lucide-react";
import { sellerApi } from "../services/sellerApi";

/**
 * Seller: where customers pay this shop directly for orders.
 * QR image (uploaded with multer → saved by the backend media service),
 * UPI ID and bank account (account number + IFSC). Stored in the DB.
 */
const empty = { qrImage: "", upiId: "", accountHolderName: "", accountNumber: "", ifsc: "" };

const PaymentDetailsCard = () => {
  const [form, setForm] = useState(empty);
  const [qrFile, setQrFile] = useState(null);
  const [qrPreview, setQrPreview] = useState("");
  const [removeQr, setRemoveQr] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await sellerApi.getPaymentDetails();
      const d = res.data?.result || empty;
      setForm({ ...empty, ...d });
      setQrPreview(d.qrImage || "");
      setQrFile(null);
      setRemoveQr(false);
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to load payment details");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const pickQr = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(f.type)) { toast.error("QR must be a PNG, JPG or WEBP image"); return; }
    if (f.size > 5 * 1024 * 1024) { toast.error("QR image must be under 5 MB"); return; }
    setQrFile(f);
    setRemoveQr(false);
    setQrPreview(URL.createObjectURL(f));
  };

  const save = async (e) => {
    e.preventDefault();
    const upi = form.upiId.trim();
    const acc = form.accountNumber.replace(/\s/g, "");
    const ifsc = form.ifsc.trim().toUpperCase();
    if (upi && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi)) return toast.error("Enter a valid UPI ID (e.g. name@okaxis)");
    if (acc && !/^\d{6,18}$/.test(acc)) return toast.error("Account number must be 6 to 18 digits");
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return toast.error("Enter a valid IFSC code (e.g. SBIN0001234)");
    if ((acc && !ifsc) || (!acc && ifsc)) return toast.error("Enter both account number and IFSC");
    const willHaveQr = qrFile || (qrPreview && !removeQr);
    if (!willHaveQr && !upi && !(acc && ifsc)) return toast.error("Add at least one: QR, UPI ID or bank account");

    const fd = new FormData();
    fd.append("upiId", upi);
    fd.append("accountHolderName", form.accountHolderName.trim());
    fd.append("accountNumber", acc);
    fd.append("ifsc", ifsc);
    if (qrFile) fd.append("qrImage", qrFile);
    if (removeQr && !qrFile) fd.append("removeQr", "true");

    setSaving(true);
    try {
      await sellerApi.updatePaymentDetails(fd);
      toast.success("Payment details saved. Customers will see these at checkout.");
      await load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Failed to save payment details");
    } finally {
      setSaving(false);
    }
  };

  const input = "w-full px-3 py-2.5 bg-white rounded-lg text-sm font-medium outline-none border border-slate-200 focus:border-emerald-400";

  return (
    <div className="bg-white rounded-lg p-6 sm:p-8 shadow-[0_20px_50px_rgba(0,0,0,0.05)] space-y-4">
      <div>
        <h4 className="text-sm font-black text-slate-900">Payment Details (for customer orders)</h4>
        <p className="text-[11px] font-medium text-slate-500 mt-0.5">
          Customers pay you directly using these details when they place an order. Add at least one.
        </p>
      </div>

      {loading ? (
        <p className="text-xs font-semibold text-slate-400">Loading...</p>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1"><QrCode size={12} /> Payment QR</p>
            <div className="flex items-center gap-4">
              <div className="h-28 w-28 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                {qrPreview && !removeQr ? (
                  <img src={qrPreview} alt="Payment QR" className="h-full w-full object-contain" />
                ) : (
                  <QrCode className="h-8 w-8 text-slate-300" />
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer">
                  <Upload size={13} /> {qrPreview && !removeQr ? "Change QR" : "Upload QR"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickQr} />
                </label>
                {qrPreview && !removeQr && (
                  <button type="button" onClick={() => { setRemoveQr(true); setQrFile(null); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-red-600 hover:bg-red-50">
                    <Trash2 size={13} /> Remove QR
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1"><Smartphone size={12} /> UPI ID</p>
            <input value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value.trim() })} placeholder="e.g. shopname@okaxis" className={input} />
          </div>

          <div className="space-y-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1"><Landmark size={12} /> Bank Account</p>
            <input value={form.accountHolderName} onChange={(e) => setForm({ ...form, accountHolderName: e.target.value })} placeholder="Account holder name" className={input} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input value={form.accountNumber} inputMode="numeric" onChange={(e) => setForm({ ...form, accountNumber: e.target.value.replace(/\D/g, "").slice(0, 18) })} placeholder="Account number" className={input} />
              <input value={form.ifsc} onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase().slice(0, 11) })} placeholder="IFSC code" className={input} />
            </div>
          </div>

          <button type="submit" disabled={saving} className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider disabled:opacity-60">
            {saving ? "Saving..." : "Save Payment Details"}
          </button>
        </form>
      )}
    </div>
  );
};

export default PaymentDetailsCard;
