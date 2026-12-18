import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Landmark, Plus, X, Copy, Upload, FileText, Clock, CheckCircle2, XCircle, Eye, Loader2 } from 'lucide-react';

/**
 * Add money to the wallet by bank transfer (customer / seller / delivery).
 * The user transfers to the company bank account (Admin → Settings), then submits
 * amount + UTR + receipt. The wallet is credited only after admin verification.
 *
 * Props:
 *   api: { list(params), submit(formData), receipt(id) }   (role-specific endpoints)
 *   onCredited?: () => void   called after a successful submit (to refresh balances)
 *   minDeposit?: number       higher minimum for this screen (e.g. signup); the admin minimum still applies
 *   stacked?: boolean         button below the title, for narrow cards
 */

const STATUS_STYLE = {
    PENDING: { label: 'Pending verification', cls: 'bg-amber-50 text-amber-700 border-amber-200', Icon: Clock },
    APPROVED: { label: 'Credited', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
    REJECTED: { label: 'Rejected', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: XCircle },
};

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

const formatMoney = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const errorMessage = (e, fallback) => e?.response?.data?.message || fallback;

function CopyRow({ label, value }) {
    if (!value) return null;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(value);
            toast.success(`${label} copied`);
        } catch {
            toast.error('Could not copy');
        }
    };
    return (
        <div className="flex items-center justify-between gap-3 py-1.5">
            <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
                <p className="truncate text-sm font-bold text-slate-800">{value}</p>
            </div>
            <button type="button" onClick={copy} className="shrink-0 rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50" aria-label={`Copy ${label}`}>
                <Copy size={14} />
            </button>
        </div>
    );
}

export default function WalletDepositSection({ api, onCredited, minDeposit = 1, stacked = false }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [open, setOpen] = useState(false);
    const [amount, setAmount] = useState('');
    const [utr, setUtr] = useState('');
    const [file, setFile] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const [viewing, setViewing] = useState(null); // { url, type }

    const load = useCallback(async () => {
        try {
            const res = await api.list({ limit: 10 });
            setData(res?.data?.result || null);
        } catch {
            setData(null);
        } finally {
            setLoading(false);
        }
    }, [api]);

    useEffect(() => { load(); }, [load]);

    useEffect(() => () => { if (viewing?.url) URL.revokeObjectURL(viewing.url); }, [viewing]);

    const bank = data?.companyBank || {};
    const hasBank = !!((bank.accountNumber && bank.ifsc) || bank.upiId || bank.qrImage);
    const minAmount = Math.max(Number(data?.minAmount || 1), Number(minDeposit || 1));

    const resetForm = () => { setAmount(''); setUtr(''); setFile(null); };

    const pickFile = (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        if (!ACCEPTED.includes(f.type)) return toast.error('Receipt must be a JPG, PNG, WEBP or PDF file');
        if (f.size > MAX_RECEIPT_BYTES) return toast.error('Receipt must be under 5 MB');
        setFile(f);
    };

    const submit = async (e) => {
        e.preventDefault();
        const amt = String(amount).trim();
        if (!/^\d{1,9}(\.\d{1,2})?$/.test(amt) || Number(amt) <= 0) return toast.error('Please enter a valid amount');
        if (Number(amt) < minAmount) return toast.error(`Minimum deposit amount is ₹${minAmount}`);
        const cleanUtr = utr.replace(/\s/g, '').toUpperCase();
        if (!/^[A-Z0-9]{6,30}$/.test(cleanUtr)) return toast.error('Please enter a valid UTR / Transaction ID (6-30 letters or digits)');
        if (!file) return toast.error('Please upload the payment receipt');

        const form = new FormData();
        form.append('amount', amt);
        form.append('utr', cleanUtr);
        form.append('receipt', file);
        setSubmitting(true);
        try {
            await api.submit(form);
            toast.success('Deposit request submitted. Your wallet will be credited after admin verification.');
            resetForm();
            setOpen(false);
            await load();
            onCredited?.();
        } catch (err) {
            toast.error(errorMessage(err, 'Could not submit the deposit request'));
        } finally {
            setSubmitting(false);
        }
    };

    const viewReceipt = async (d) => {
        try {
            const res = await api.receipt(d._id);
            const blob = res?.data instanceof Blob ? res.data : new Blob([res?.data]);
            setViewing({ url: URL.createObjectURL(blob), type: d.receiptType });
        } catch {
            toast.error('Could not load the receipt');
        }
    };

    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className={stacked ? 'flex flex-col gap-3' : 'flex items-center justify-between gap-3'}>
                <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                        <Landmark size={20} />
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-base font-bold text-slate-800">Add Money (Bank Transfer)</h3>
                        <p className="text-xs text-slate-500">Credited after admin verifies the payment</p>
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    disabled={loading}
                    className="flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                    <Plus size={16} /> Add Money
                </button>
            </div>

            {data?.pendingCount > 0 && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                    {formatMoney(data.pendingAmount)} waiting for admin verification ({data.pendingCount} request{data.pendingCount > 1 ? 's' : ''})
                </div>
            )}

            {loading ? (
                <div className="mt-4 flex justify-center py-4 text-slate-400"><Loader2 className="animate-spin" size={20} /></div>
            ) : data?.items?.length ? (
                <ul className="mt-3 divide-y divide-slate-100">
                    {data.items.map((d) => {
                        const st = STATUS_STYLE[d.status] || STATUS_STYLE.PENDING;
                        return (
                            <li key={d._id} className="flex items-start justify-between gap-3 py-2.5">
                                <div className="min-w-0">
                                    <p className="text-sm font-bold text-slate-800">{formatMoney(d.amount)}</p>
                                    <p className="truncate text-[11px] text-slate-500">UTR {d.utr} • {new Date(d.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
                                    {d.status === 'REJECTED' && d.adminNote && (
                                        <p className="mt-0.5 text-[11px] font-medium text-rose-600">Reason: {d.adminNote}</p>
                                    )}
                                </div>
                                <div className="flex shrink-0 flex-col items-end gap-1">
                                    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
                                        <st.Icon size={11} /> {st.label}
                                    </span>
                                    <button type="button" onClick={() => viewReceipt(d)} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800">
                                        <Eye size={12} /> Receipt
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p className="mt-3 text-xs text-slate-400">No deposit requests yet.</p>
            )}

            {open && (
                <div className="fixed inset-0 z-[1200] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={() => !submitting && setOpen(false)}>
                    <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
                        <div className="mb-3 flex items-center justify-between">
                            <h3 className="text-lg font-black text-slate-900">Add Money to Wallet</h3>
                            <button type="button" onClick={() => !submitting && setOpen(false)} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close"><X size={18} /></button>
                        </div>

                        {!hasBank ? (
                            <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Company bank details are not available yet. Please try again later.</p>
                        ) : (
                            <form onSubmit={submit} className="space-y-4">
                                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                                    <p className="mb-1 text-xs font-bold text-slate-700">Step 1: Transfer the amount to this account</p>
                                    <CopyRow label="Account holder" value={bank.accountHolderName} />
                                    <CopyRow label="Bank" value={bank.bankName} />
                                    <CopyRow label="Account number" value={bank.accountNumber} />
                                    <CopyRow label="IFSC" value={bank.ifsc} />
                                    <CopyRow label="UPI ID" value={bank.upiId} />
                                    {bank.qrImage && (
                                        <div className="mt-2 flex justify-center">
                                            <img src={bank.qrImage} alt="Company payment QR" className="h-44 w-44 rounded-xl border border-slate-200 bg-white object-contain p-1" />
                                        </div>
                                    )}
                                </div>

                                <p className="text-xs font-bold text-slate-700">Step 2: Enter the payment details</p>
                                <label className="block">
                                    <span className="text-xs font-semibold text-slate-600">Amount transferred (₹)</span>
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={amount}
                                        onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
                                        placeholder={`Minimum ₹${minAmount}`}
                                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-500"
                                    />
                                </label>
                                <label className="block">
                                    <span className="text-xs font-semibold text-slate-600">UTR / Transaction ID</span>
                                    <input
                                        type="text"
                                        value={utr}
                                        onChange={(e) => setUtr(e.target.value.toUpperCase().replace(/[^A-Z0-9\s]/g, ''))}
                                        maxLength={34}
                                        placeholder="12-digit UTR from your bank / UPI app"
                                        className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold uppercase outline-none focus:border-emerald-500"
                                    />
                                </label>
                                <div>
                                    <span className="text-xs font-semibold text-slate-600">Payment receipt / screenshot</span>
                                    <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-3 text-sm text-slate-600 hover:bg-slate-50">
                                        {file ? <FileText size={18} className="text-emerald-600" /> : <Upload size={18} />}
                                        <span className="truncate">{file ? file.name : 'Upload JPG, PNG, WEBP or PDF (max 5 MB)'}</span>
                                        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={pickFile} />
                                    </label>
                                </div>
                                <p className="text-[11px] leading-relaxed text-slate-500">
                                    Your wallet is credited only after admin confirms the amount in the company bank account. A wrong UTR or receipt will be rejected.
                                </p>
                                <button
                                    type="submit"
                                    disabled={submitting}
                                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                >
                                    {submitting && <Loader2 size={16} className="animate-spin" />} Submit for Verification
                                </button>
                            </form>
                        )}
                    </div>
                </div>
            )}

            {viewing && (
                <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/70 p-4" onClick={() => setViewing(null)}>
                    <div className="relative max-h-[90dvh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-2" onClick={(e) => e.stopPropagation()}>
                        <button type="button" onClick={() => setViewing(null)} className="absolute right-2 top-2 rounded-full bg-white/90 p-1.5 shadow" aria-label="Close"><X size={16} /></button>
                        {viewing.type === 'pdf' ? (
                            <iframe title="Receipt" src={viewing.url} className="h-[80dvh] w-full rounded-xl" />
                        ) : (
                            <img src={viewing.url} alt="Receipt" className="w-full rounded-xl object-contain" />
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
