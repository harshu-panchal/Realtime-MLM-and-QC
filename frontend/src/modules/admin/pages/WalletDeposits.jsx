import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Landmark, Clock, CheckCircle2, XCircle, Eye, RotateCw, Play, X, Loader2, ShieldCheck, ShieldOff, Search, AlertTriangle } from 'lucide-react';
import Card from '@shared/components/ui/Card';
import Pagination from '@shared/components/ui/Pagination';
import { cn } from '@/lib/utils';
import { adminApi } from '../services/adminApi';

/**
 * Admin → Wallet Deposits & Settlements
 *  - Deposits: customer / seller / rider bank-transfer requests (amount, UTR, receipt).
 *    Approve only after the money is seen in the company bank account.
 *  - Settlements: automatic daily seller bank settlements (Pending / Processing / Completed / Failed).
 *  - Seller Wallets: balances, amount on hold, bank verification (needed for settlement).
 */

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const errMsg = (e, f) => e?.response?.data?.message || f;

const OWNER_LABEL = { CUSTOMER: 'Customer', SELLER: 'Seller', DELIVERY_PARTNER: 'Delivery Partner' };
const DEPOSIT_BADGE = {
    PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
    APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
};
const SETTLEMENT_BADGE = {
    PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
    PROCESSING: 'bg-sky-50 text-sky-700 border-sky-200',
    COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
};

function Badge({ cls, children }) {
    return <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-black uppercase tracking-wide', cls)}>{children}</span>;
}

function StatCard({ label, count, amount, tone, active, onClick }) {
    return (
        <button type="button" onClick={onClick} className={cn('rounded-2xl border p-4 text-left transition-all', active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-100 bg-white hover:border-slate-300')}>
            <p className={cn('text-[10px] font-black uppercase tracking-widest', active ? 'text-slate-300' : 'text-slate-500')}>{label}</p>
            <p className={cn('mt-1 text-xl font-black', active ? 'text-white' : tone)}>{count ?? 0}</p>
            {amount !== undefined && <p className={cn('text-xs font-bold', active ? 'text-slate-300' : 'text-slate-500')}>{inr(amount)}</p>}
        </button>
    );
}

function PromptModal({ title, label, placeholder, confirmText, tone = 'emerald', onConfirm, onClose, required = true, pattern, hint }) {
    const [value, setValue] = useState('');
    const [busy, setBusy] = useState(false);
    const submit = async (e) => {
        e.preventDefault();
        const v = value.trim();
        if (required && !v) return toast.error(`Please enter ${label.toLowerCase()}`);
        if (pattern && v && !pattern.test(v)) return toast.error(hint || `Invalid ${label.toLowerCase()}`);
        setBusy(true);
        try {
            await onConfirm(v);
            onClose();
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 p-4" onClick={() => !busy && onClose()}>
            <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-3xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                    <h3 className="text-lg font-black text-slate-900">{title}</h3>
                    <button type="button" onClick={() => !busy && onClose()} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
                </div>
                <label className="block">
                    <span className="text-xs font-bold text-slate-600">{label}</span>
                    <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none focus:border-slate-900" autoFocus />
                </label>
                {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
                <button type="submit" disabled={busy} className={cn('flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white disabled:opacity-60', tone === 'rose' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700')}>
                    {busy && <Loader2 size={16} className="animate-spin" />} {confirmText}
                </button>
            </form>
        </div>
    );
}

function ReceiptViewer({ viewing, onClose }) {
    if (!viewing) return null;
    return (
        <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
            <div className="relative max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl bg-white p-2" onClick={(e) => e.stopPropagation()}>
                <button type="button" onClick={onClose} className="absolute right-2 top-2 z-10 rounded-full bg-white/90 p-1.5 shadow"><X size={16} /></button>
                {viewing.type === 'pdf'
                    ? <iframe title="Receipt" src={viewing.url} className="h-[80vh] w-full rounded-xl" />
                    : <img src={viewing.url} alt="Receipt" className="w-full rounded-xl object-contain" />}
            </div>
        </div>
    );
}

/* ---------------- Deposits ---------------- */

function DepositsTab() {
    const [status, setStatus] = useState('PENDING');
    const [ownerType, setOwnerType] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [prompt, setPrompt] = useState(null);
    const [viewing, setViewing] = useState(null);
    const [approving, setApproving] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await adminApi.getWalletDeposits({ status: status || undefined, ownerType: ownerType || undefined, search: search.trim() || undefined, page, limit: 25 });
            setData(res?.data?.result || null);
        } catch (e) {
            toast.error(errMsg(e, 'Could not load deposits'));
        } finally {
            setLoading(false);
        }
    }, [status, ownerType, search, page]);

    useEffect(() => { load(); }, [load]);
    useEffect(() => () => { if (viewing?.url) URL.revokeObjectURL(viewing.url); }, [viewing]);

    const view = async (d) => {
        try {
            const res = await adminApi.getWalletDepositReceipt(d._id);
            setViewing({ url: URL.createObjectURL(res.data), type: d.receiptType });
        } catch (e) {
            toast.error('Could not load the receipt');
        }
    };

    const approve = async (d) => {
        if (!window.confirm(`Approve ${inr(d.amount)} for ${d.owner?.name}?\n\nUTR: ${d.utr}\n\nApprove only after you see this amount in the company bank account.`)) return;
        setApproving(d._id);
        try {
            await adminApi.approveWalletDeposit(d._id, {});
            toast.success('Deposit approved and wallet credited');
            load();
        } catch (e) {
            toast.error(errMsg(e, 'Could not approve'));
        } finally {
            setApproving(null);
        }
    };

    const reject = (d) => setPrompt({
        title: 'Reject Deposit',
        label: 'Reason',
        placeholder: 'e.g. Amount not received in bank',
        confirmText: 'Reject',
        tone: 'rose',
        onConfirm: async (note) => {
            try {
                await adminApi.rejectWalletDeposit(d._id, { note });
                toast.success('Deposit rejected');
                load();
            } catch (e) {
                toast.error(errMsg(e, 'Could not reject'));
                throw e;
            }
        },
    });

    const s = data?.summary || {};
    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard label="Pending" count={s.PENDING?.count} amount={s.PENDING?.amount} tone="text-amber-600" active={status === 'PENDING'} onClick={() => { setStatus('PENDING'); setPage(1); }} />
                <StatCard label="Approved" count={s.APPROVED?.count} amount={s.APPROVED?.amount} tone="text-emerald-600" active={status === 'APPROVED'} onClick={() => { setStatus('APPROVED'); setPage(1); }} />
                <StatCard label="Rejected" count={s.REJECTED?.count} amount={s.REJECTED?.amount} tone="text-rose-600" active={status === 'REJECTED'} onClick={() => { setStatus('REJECTED'); setPage(1); }} />
                <StatCard label="All" count={(s.PENDING?.count || 0) + (s.APPROVED?.count || 0) + (s.REJECTED?.count || 0)} tone="text-slate-900" active={status === ''} onClick={() => { setStatus(''); setPage(1); }} />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search UTR or deposit ID" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-slate-900" />
                </div>
                <select value={ownerType} onChange={(e) => { setOwnerType(e.target.value); setPage(1); }} className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-semibold outline-none">
                    <option value="">All users</option>
                    <option value="CUSTOMER">Customers</option>
                    <option value="SELLER">Sellers</option>
                    <option value="DELIVERY_PARTNER">Delivery Partners</option>
                </select>
                <button type="button" onClick={load} className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"><RotateCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</button>
            </div>

            <Card className="overflow-hidden border-none p-0 shadow-sm ring-1 ring-slate-100">
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] text-left">
                        <thead className="bg-slate-50/70">
                            <tr>
                                {['Date', 'User', 'Amount', 'UTR', 'Receipt', 'Status', 'Action'].map((h) => (
                                    <th key={h} className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-600">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {loading && !data ? (
                                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400"><Loader2 className="mx-auto animate-spin" /></td></tr>
                            ) : !data?.items?.length ? (
                                <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">No deposits found.</td></tr>
                            ) : data.items.map((d) => (
                                <tr key={d._id} className="align-top">
                                    <td className="px-4 py-3 text-xs font-bold text-slate-600">{when(d.createdAt)}<p className="text-[10px] font-medium text-slate-400">{d.depositId}</p></td>
                                    <td className="px-4 py-3">
                                        <p className="text-sm font-black text-slate-900">{d.owner?.name}</p>
                                        <p className="text-[11px] text-slate-500">{OWNER_LABEL[d.ownerType]} • {d.owner?.phone || '-'}</p>
                                    </td>
                                    <td className="px-4 py-3 text-sm font-black text-slate-900">{inr(d.amount)}</td>
                                    <td className="px-4 py-3 font-mono text-xs font-bold text-slate-700">{d.utr}</td>
                                    <td className="px-4 py-3"><button type="button" onClick={() => view(d)} className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline"><Eye size={14} /> View</button></td>
                                    <td className="px-4 py-3">
                                        <Badge cls={DEPOSIT_BADGE[d.status]}>{d.status}</Badge>
                                        {d.adminNote && <p className="mt-1 max-w-[180px] text-[11px] text-slate-500">{d.adminNote}</p>}
                                        {d.reviewedAt && <p className="text-[10px] text-slate-400">{when(d.reviewedAt)}</p>}
                                    </td>
                                    <td className="px-4 py-3">
                                        {d.status === 'PENDING' ? (
                                            <div className="flex gap-2">
                                                <button type="button" disabled={approving === d._id} onClick={() => approve(d)} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                                                    {approving === d._id ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Approve
                                                </button>
                                                <button type="button" onClick={() => reject(d)} className="flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"><XCircle size={13} /> Reject</button>
                                            </div>
                                        ) : <span className="text-xs text-slate-400">-</span>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
            {data?.totalPages > 1 && (
                <Pagination page={page} totalPages={data.totalPages} total={data.total} pageSize={25} onPageChange={setPage} />
            )}
            {prompt && <PromptModal {...prompt} onClose={() => setPrompt(null)} />}
            <ReceiptViewer viewing={viewing} onClose={() => setViewing(null)} />
        </div>
    );
}

/* ---------------- Settlements ---------------- */

function SettlementsTab() {
    const [status, setStatus] = useState('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [running, setRunning] = useState(false);
    const [prompt, setPrompt] = useState(null);
    const [expanded, setExpanded] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await adminApi.getSettlements({ status: status || undefined, page, limit: 25 });
            setData(res?.data?.result || null);
        } catch (e) {
            toast.error(errMsg(e, 'Could not load settlements'));
        } finally {
            setLoading(false);
        }
    }, [status, page]);

    useEffect(() => { load(); }, [load]);

    const runNow = async () => {
        if (!window.confirm('Run seller settlement now for all eligible sellers?')) return;
        setRunning(true);
        try {
            const res = await adminApi.runSettlementsNow();
            toast.success(res?.data?.message || 'Settlement run finished');
            load();
        } catch (e) {
            toast.error(errMsg(e, 'Could not run settlements'));
        } finally {
            setRunning(false);
        }
    };

    const complete = (t) => setPrompt({
        title: 'Mark as Paid',
        label: 'Bank UTR',
        placeholder: 'UTR of the transfer to the seller',
        confirmText: 'Mark Paid',
        pattern: /^[A-Za-z0-9]{6,30}$/,
        hint: 'Use this only if you paid the seller from the company bank yourself. 6-30 letters or digits.',
        onConfirm: async (utr) => {
            try {
                await adminApi.completeSettlement(t._id, { utr });
                toast.success('Settlement marked as paid');
                load();
            } catch (e) {
                toast.error(errMsg(e, 'Could not update'));
                throw e;
            }
        },
    });

    const fail = (t) => setPrompt({
        title: 'Mark as Failed',
        label: 'Reason',
        placeholder: 'e.g. Bank account closed',
        confirmText: 'Mark Failed (return amount to wallet)',
        tone: 'rose',
        onConfirm: async (reason) => {
            try {
                await adminApi.failSettlement(t._id, { reason });
                toast.success('Marked as failed. Amount returned to the seller wallet.');
                load();
            } catch (e) {
                toast.error(errMsg(e, 'Could not update'));
                throw e;
            }
        },
    });

    const retry = async (t) => {
        try {
            await adminApi.retrySettlement(t._id);
            toast.success('Sent to payout provider again');
            load();
        } catch (e) {
            toast.error(errMsg(e, 'Could not retry'));
        }
    };

    const s = data?.summary || {};
    const cfg = data?.settings;
    const canManual = (t) => (t.status === 'PENDING');
    return (
        <div className="space-y-4">
            {cfg && (
                <div className="flex flex-col gap-3 rounded-2xl border border-slate-100 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-xs font-semibold text-slate-600 space-y-0.5">
                        <p>Automatic settlement: <b className={cfg.enabled ? 'text-emerald-600' : 'text-rose-600'}>{cfg.enabled ? `ON, daily at ${cfg.time} (${cfg.timezone})` : 'OFF'}</b></p>
                        <p>Minimum settlement {inr(cfg.minAmount)} • Seller keeps {inr(cfg.keepBalance)} for commission • Payout provider: <b className={cfg.providerConfigured ? 'text-emerald-600' : 'text-amber-600'}>{cfg.providerConfigured ? 'RazorpayX connected' : 'Not connected (pay manually and enter UTR)'}</b></p>
                        <p className="text-slate-400">Change time / minimum in Admin Settings → Wallet & Settlement.</p>
                    </div>
                    <button type="button" onClick={runNow} disabled={running} className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-black uppercase tracking-wider text-white hover:bg-slate-800 disabled:opacity-60">
                        {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Run Now
                    </button>
                </div>
            )}

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <StatCard label="All" count={(s.PENDING?.count || 0) + (s.PROCESSING?.count || 0) + (s.COMPLETED?.count || 0) + (s.FAILED?.count || 0)} tone="text-slate-900" active={status === ''} onClick={() => { setStatus(''); setPage(1); }} />
                <StatCard label="Pending" count={s.PENDING?.count} amount={s.PENDING?.amount} tone="text-amber-600" active={status === 'PENDING'} onClick={() => { setStatus('PENDING'); setPage(1); }} />
                <StatCard label="Processing" count={s.PROCESSING?.count} amount={s.PROCESSING?.amount} tone="text-sky-600" active={status === 'PROCESSING'} onClick={() => { setStatus('PROCESSING'); setPage(1); }} />
                <StatCard label="Completed" count={s.COMPLETED?.count} amount={s.COMPLETED?.amount} tone="text-emerald-600" active={status === 'COMPLETED'} onClick={() => { setStatus('COMPLETED'); setPage(1); }} />
                <StatCard label="Failed" count={s.FAILED?.count} amount={s.FAILED?.amount} tone="text-rose-600" active={status === 'FAILED'} onClick={() => { setStatus('FAILED'); setPage(1); }} />
            </div>

            <Card className="overflow-hidden border-none p-0 shadow-sm ring-1 ring-slate-100">
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px] text-left">
                        <thead className="bg-slate-50/70">
                            <tr>
                                {['Date', 'Seller', 'Amount', 'Bank', 'Reference / UTR', 'Status', 'Action'].map((h) => (
                                    <th key={h} className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-600">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {loading && !data ? (
                                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400"><Loader2 className="mx-auto animate-spin" /></td></tr>
                            ) : !data?.items?.length ? (
                                <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">No settlements yet.</td></tr>
                            ) : data.items.map((t) => (
                                <React.Fragment key={t._id}>
                                    <tr className="align-top">
                                        <td className="px-4 py-3 text-xs font-bold text-slate-600">{when(t.createdAt)}</td>
                                        <td className="px-4 py-3"><p className="text-sm font-black text-slate-900">{t.seller?.name || '-'}</p><p className="text-[11px] text-slate-500">{t.seller?.phone}</p></td>
                                        <td className="px-4 py-3 text-sm font-black text-slate-900">{inr(t.amount)}</td>
                                        <td className="px-4 py-3 text-[11px] font-semibold text-slate-600">{t.bank?.accountHolderName}<br />XXXX{t.bank?.accountLast4} • {t.bank?.ifsc}</td>
                                        <td className="px-4 py-3 text-[11px] font-mono text-slate-600">
                                            <p className="break-all">{t.settlementId}</p>
                                            {t.payoutId && <p className="text-slate-400">Payout {t.payoutId}</p>}
                                            {t.utr && <p className="font-bold text-emerald-700">UTR {t.utr}</p>}
                                        </td>
                                        <td className="px-4 py-3">
                                            <Badge cls={SETTLEMENT_BADGE[t.status]}>{t.status}</Badge>
                                            <p className="mt-1 text-[10px] font-semibold text-slate-400">{t.provider} {t.payoutStatus ? `• ${t.payoutStatus}` : ''}</p>
                                            {t.failureReason && <p className="mt-1 flex max-w-[200px] items-start gap-1 text-[11px] text-rose-600"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{t.failureReason}</p>}
                                        </td>
                                        <td className="px-4 py-3">
                                            <div className="flex flex-wrap gap-1.5">
                                                {canManual(t) && (
                                                    <>
                                                        <button type="button" onClick={() => complete(t)} className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700">Mark Paid</button>
                                                        <button type="button" onClick={() => fail(t)} className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100">Mark Failed</button>
                                                        {cfg?.providerConfigured && <button type="button" onClick={() => retry(t)} className="rounded-lg bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100">Retry</button>}
                                                    </>
                                                )}
                                                <button type="button" onClick={() => setExpanded(expanded === t._id ? null : t._id)} className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200">History</button>
                                            </div>
                                        </td>
                                    </tr>
                                    {expanded === t._id && (
                                        <tr><td colSpan={7} className="bg-slate-50/60 px-6 py-3">
                                            <ul className="space-y-1">
                                                {(t.history || []).map((h, i) => (
                                                    <li key={i} className="text-[11px] text-slate-600"><b>{h.status}</b> • {when(h.at)} {h.source ? `• ${h.source}` : ''} {h.note ? `• ${h.note}` : ''}</li>
                                                ))}
                                            </ul>
                                        </td></tr>
                                    )}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
            {data?.totalPages > 1 && (
                <Pagination page={page} totalPages={data.totalPages} total={data.total} pageSize={25} onPageChange={setPage} />
            )}
            {prompt && <PromptModal {...prompt} onClose={() => setPrompt(null)} />}
        </div>
    );
}

/* ---------------- Seller wallets ---------------- */

function SellerWalletsTab() {
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await adminApi.getSellerWallets({ search: search.trim() || undefined, page, limit: 25 });
            setData(res?.data?.result || null);
        } catch (e) {
            toast.error(errMsg(e, 'Could not load seller wallets'));
        } finally {
            setLoading(false);
        }
    }, [search, page]);

    useEffect(() => { load(); }, [load]);

    const toggleBank = async (s) => {
        const verify = !s.bank.verified;
        if (verify && !window.confirm(`Verify bank account for ${s.name}?\n\n${s.bank.accountHolderName}\nA/c ${s.bank.accountNumber}\nIFSC ${s.bank.ifsc}\n\nAutomatic settlements will be paid to this account.`)) return;
        setBusy(s._id);
        try {
            await adminApi.setSellerBankVerified(s._id, { verified: verify });
            toast.success(verify ? 'Bank account verified' : 'Bank verification removed');
            load();
        } catch (e) {
            toast.error(errMsg(e, 'Could not update'));
        } finally {
            setBusy(null);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex gap-2">
                <div className="relative flex-1">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search shop, name or phone" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-slate-900" />
                </div>
                <button type="button" onClick={load} className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"><RotateCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</button>
            </div>
            <Card className="overflow-hidden border-none p-0 shadow-sm ring-1 ring-slate-100">
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px] text-left">
                        <thead className="bg-slate-50/70">
                            <tr>
                                {['Seller', 'Available', 'On Hold (orders)', 'Reserved (payout)', 'Settleable', 'Bank Account', 'KYC', 'Action'].map((h) => (
                                    <th key={h} className="px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-600">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {loading && !data ? (
                                <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400"><Loader2 className="mx-auto animate-spin" /></td></tr>
                            ) : !data?.items?.length ? (
                                <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">No sellers found.</td></tr>
                            ) : data.items.map((s) => (
                                <tr key={s._id} className="align-top">
                                    <td className="px-4 py-3"><p className="text-sm font-black text-slate-900">{s.name}</p><p className="text-[11px] text-slate-500">{s.phone}</p></td>
                                    <td className={cn('px-4 py-3 text-sm font-black', s.availableBalance < 0 ? 'text-rose-600' : 'text-slate-900')}>{inr(s.availableBalance)}</td>
                                    <td className="px-4 py-3 text-sm font-bold text-amber-600">{inr(s.onHold)}</td>
                                    <td className="px-4 py-3 text-sm font-bold text-sky-600">{inr(s.reservedForPayout)}</td>
                                    <td className="px-4 py-3 text-sm font-bold text-emerald-600">{inr(s.settleable)}</td>
                                    <td className="px-4 py-3 text-[11px] font-semibold text-slate-600">
                                        {s.bank.accountNumber ? (<>{s.bank.accountHolderName}<br />{s.bank.accountNumber} • {s.bank.ifsc}</>) : <span className="text-slate-400">Not added</span>}
                                        <div className="mt-1">{s.bank.verified ? <Badge cls="bg-emerald-50 text-emerald-700 border-emerald-200">Verified</Badge> : <Badge cls="bg-slate-50 text-slate-500 border-slate-200">Not verified</Badge>}</div>
                                    </td>
                                    <td className="px-4 py-3">{s.kycVerified ? <Badge cls="bg-emerald-50 text-emerald-700 border-emerald-200">Approved</Badge> : <Badge cls="bg-amber-50 text-amber-700 border-amber-200">Pending</Badge>}</td>
                                    <td className="px-4 py-3">
                                        {s.bank.accountNumber && (
                                            <button type="button" disabled={busy === s._id} onClick={() => toggleBank(s)} className={cn('flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-60', s.bank.verified ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-emerald-600 text-white hover:bg-emerald-700')}>
                                                {s.bank.verified ? <><ShieldOff size={13} /> Unverify</> : <><ShieldCheck size={13} /> Verify Bank</>}
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
            {data?.totalPages > 1 && (
                <Pagination page={page} totalPages={data.totalPages} total={data.total} pageSize={25} onPageChange={setPage} />
            )}
        </div>
    );
}

const TABS = [
    { id: 'deposits', label: 'Wallet Deposits', Icon: Landmark },
    { id: 'settlements', label: 'Seller Settlements', Icon: Clock },
    { id: 'wallets', label: 'Seller Wallets', Icon: CheckCircle2 },
];

export default function WalletDeposits() {
    const [tab, setTab] = useState('deposits');
    return (
        <div className="space-y-5">
            <div>
                <h1 className="text-2xl font-black text-slate-900">Wallet Deposits & Settlements</h1>
                <p className="text-sm text-slate-500">Verify bank-transfer deposits, track automatic seller bank settlements and seller wallet balances.</p>
            </div>
            <div className="flex gap-2 overflow-x-auto">
                {TABS.map(({ id, label, Icon }) => (
                    <button key={id} type="button" onClick={() => setTab(id)} className={cn('flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition-all', tab === id ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>
                        <Icon size={15} /> {label}
                    </button>
                ))}
            </div>
            {tab === 'deposits' && <DepositsTab />}
            {tab === 'settlements' && <SettlementsTab />}
            {tab === 'wallets' && <SellerWalletsTab />}
        </div>
    );
}
