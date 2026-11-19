import React, { useState, useMemo, useEffect } from 'react';
import Card from '@shared/components/ui/Card';
import Badge from '@shared/components/ui/Badge';
import Button from '@shared/components/ui/Button';
import Modal from '@shared/components/ui/Modal';
import {
    Wallet,
    ArrowUpRight,
    Clock,
    CheckCircle2,
    XCircle,
    History,
    Download,
    Building2,
    Info,
    ArrowRight,
    Search,
    AlertCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { BlurFade } from "@/components/ui/blur-fade";
import { sellerApi } from "../services/sellerApi";
import { toast } from "sonner";
import { useSellerEarnings } from "../context/SellerEarningsContext";
import { useSettings } from "@core/context/SettingsContext";
import Pagination from "@shared/components/ui/Pagination";

const inrC = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const Withdrawals = () => {
    const { earningsData: data, earningsLoading: loading, refreshEarnings } = useSellerEarnings();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [amount, setAmount] = useState('');
    const { settings } = useSettings();
    const [transferType, setTransferType] = useState('bank_transfer');

    // ---- Seller paid subscription (required to withdraw when a fee is set) ----
    const [subState, setSubState] = useState(null);
    const [isPayingSub, setIsPayingSub] = useState(false);
    const subBlocked = !!(subState?.required && !subState?.isActive);

    const loadSubscription = async () => {
        try {
            const res = await sellerApi.getSubscriptionStatus();
            setSubState(res.data?.result || null);
        } catch {
            setSubState(null);
        }
    };
    useEffect(() => { loadSubscription(); }, []);

    const loadRazorpay = () => new Promise((resolve) => {
        if (window.Razorpay) return resolve(true);
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
    });

    const handlePaySubscription = async () => {
        setIsPayingSub(true);
        try {
            if (!(await loadRazorpay())) {
                toast.error("Payment gateway failed to load. Please check your internet connection.");
                setIsPayingSub(false);
                return;
            }
            const res = await sellerApi.createSubscriptionOrder();
            const r = res.data?.result || {};
            if (r.exempt) {
                toast.success("Subscription is not required right now.");
                await loadSubscription();
                setIsPayingSub(false);
                return;
            }
            if (!r.razorpayOrderId) throw new Error("Unable to create subscription order");
            const rzp = new window.Razorpay({
                key: r.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: Math.round(Number(r.amount || 0) * 100),
                currency: r.currency || "INR",
                name: settings?.appName || "Seller Subscription",
                description: `Seller Subscription (${r.validityDays} days)`,
                order_id: r.razorpayOrderId,
                theme: { color: "#0f172a" },
                handler: async (pr) => {
                    try {
                        const v = await sellerApi.verifySubscriptionPayment({
                            razorpay_order_id: pr.razorpay_order_id,
                            razorpay_payment_id: pr.razorpay_payment_id,
                            razorpay_signature: pr.razorpay_signature,
                        });
                        setSubState(v.data?.result || null);
                        toast.success("Subscription activated! You can now request withdrawals.");
                    } catch (error) {
                        toast.error(error.response?.data?.message || "Payment verification failed");
                    } finally {
                        setIsPayingSub(false);
                    }
                },
                modal: { ondismiss: () => setIsPayingSub(false) },
            });
            rzp.on("payment.failed", (resp) => {
                toast.error(resp?.error?.description || "Payment failed");
                setIsPayingSub(false);
            });
            rzp.open();
        } catch (error) {
            toast.error(error.response?.data?.message || error.message || "Failed to start payment");
            setIsPayingSub(false);
        }
    };
    // ---- Commission wallet (seller pays admin commission per sale; auto-suspend when empty) ----
    const [commission, setCommission] = useState(null);
    const [commissionPage, setCommissionPage] = useState(1);
    const [isRechargeOpen, setIsRechargeOpen] = useState(false);
    const [rechargeAmount, setRechargeAmount] = useState('');
    const [isRecharging, setIsRecharging] = useState(false);

    const loadCommission = async (p = commissionPage) => {
        try {
            const res = await sellerApi.getCommissionSummary({ page: p, limit: 10 });
            setCommission(res.data?.result || null);
        } catch {
            setCommission(null);
        }
    };
    useEffect(() => { loadCommission(commissionPage); }, [commissionPage]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleRecharge = async (e) => {
        e.preventDefault();
        const value = Number(rechargeAmount);
        const minRecharge = Number(commission?.minRecharge ?? 100);
        if (!value || value < minRecharge) {
            toast.error(`Minimum recharge amount is ₹${minRecharge}`);
            return;
        }
        setIsRecharging(true);
        try {
            if (!(await loadRazorpay())) {
                toast.error("Payment gateway failed to load. Please check your internet connection.");
                setIsRecharging(false);
                return;
            }
            const res = await sellerApi.createWalletRechargeOrder({ amount: value });
            const r = res.data?.result || {};
            if (!r.razorpayOrderId) throw new Error("Unable to create recharge order");
            const rzp = new window.Razorpay({
                key: r.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: Math.round(Number(r.amount || 0) * 100),
                currency: r.currency || "INR",
                name: settings?.appName || "Wallet Recharge",
                description: "Seller Wallet Recharge",
                order_id: r.razorpayOrderId,
                theme: { color: "#0f172a" },
                handler: async (pr) => {
                    try {
                        const v = await sellerApi.verifyWalletRecharge({
                            razorpay_order_id: pr.razorpay_order_id,
                            razorpay_payment_id: pr.razorpay_payment_id,
                            razorpay_signature: pr.razorpay_signature,
                        });
                        const result = v.data?.result || {};
                        toast.success(result.changed === "activated" ? "Wallet recharged! Your shop is active again." : "Wallet recharged successfully!");
                        setIsRechargeOpen(false);
                        setRechargeAmount('');
                        setCommissionPage(1);
                        await loadCommission(1);
                        refreshEarnings();
                    } catch (error) {
                        toast.error(error.response?.data?.message || "Payment verification failed");
                    } finally {
                        setIsRecharging(false);
                    }
                },
                modal: { ondismiss: () => setIsRecharging(false) },
            });
            rzp.on("payment.failed", (resp) => {
                toast.error(resp?.error?.description || "Payment failed");
                setIsRecharging(false);
            });
            rzp.open();
        } catch (error) {
            toast.error(error.response?.data?.message || error.message || "Failed to start payment");
            setIsRecharging(false);
        }
    };

    const [isSubmitting, setIsSubmitting] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    const ledger = Array.isArray(data?.ledger) ? data.ledger : [];
    const withdrawalHistory = ledger.filter((t) => (t.type || '').toString() === 'Withdrawal');

    const filteredHistory = useMemo(() => {
        const term = searchTerm.toLowerCase();
        const result = withdrawalHistory.filter((item) => {
            const id = (item.id ?? item.ref ?? '').toString().toLowerCase();
            const status = (item.status ?? '').toString().toLowerCase();
            const method = (item.method ?? item.customer ?? '').toString().toLowerCase();
            const amount = Math.abs(Number(item.amount ?? 0)).toString();
            return (
                !term ||
                id.includes(term) ||
                status.includes(term) ||
                method.includes(term) ||
                amount.includes(term)
            );
        });
        // Reset page if out of range
        const totalPages = Math.max(1, Math.ceil(result.length / pageSize));
        if (page > totalPages) {
            setPage(1);
        }
        return result;
    }, [withdrawalHistory, searchTerm, page, pageSize]);

    const paginatedHistory = useMemo(() => {
        const start = (page - 1) * pageSize;
        const end = start + pageSize;
        return filteredHistory.slice(start, end);
    }, [filteredHistory, page, pageSize]);

    const handleDownloadReceipt = (item) => {
        const id = item.id || item.ref || item.reference || 'withdrawal';
        const lines = [];
        lines.push('Withdrawal Receipt');
        lines.push(`ID,${id}`);
        lines.push(`Status,${item.status ?? ''}`);
        lines.push(`Date,${item.date ?? ''}`);
        lines.push(`Time,${item.time ?? ''}`);
        lines.push(`Amount,₹${Math.abs(item.amount ?? 0).toLocaleString()}`);
        lines.push(`Method,${item.customer ?? 'Bank Transfer'}`);
        if (item.reason) {
            lines.push(`Reason,${item.reason}`);
        }
        const csvContent = lines.join('\n');
        const blob = new Blob(["\uFEFF" + csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `withdrawal-receipt-${id}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success('Receipt downloaded');
    };

    const handleSubmitRequest = async (e) => {
        e.preventDefault();
        const settled = Number(data?.balances?.settledBalance ?? 0);
        const pending = Math.abs(Number(data?.balances?.pendingPayouts ?? 0));
        const available = commission ? Math.max(0, Math.min(settled - pending, Number(commission.withdrawable ?? 0))) : Math.max(0, settled - pending);

        if (!amount || parseFloat(amount) <= 0 || parseFloat(amount) > available) {
            toast.error(`Please enter a valid amount within your available balance (₹${available}).`);
            return;
        }

        try {
            setIsSubmitting(true);
            const response = await sellerApi.requestWithdrawal({ amount: parseFloat(amount) , transferType });
            if (response.data.success) {
                toast.success('Withdrawal request submitted successfully!');
                setIsModalOpen(false);
                setAmount('');
                refreshEarnings();
                loadCommission(commissionPage);
            }
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to submit request");
        } finally {
            setIsSubmitting(false);
        }
    };

    if (loading) {
        return <div className="flex items-center justify-center h-screen font-black text-slate-600">LOADING WITHDRAWALS...</div>;
    }

    const balances = {
        available: Number(data.balances?.availableBalance ?? 0),
        onHold: Number(data.balances?.onHoldBalance ?? 0),
        pending: Math.abs(Number(data.balances?.pendingPayouts ?? 0)),
        lastWithdrawal: Math.abs(withdrawalHistory[0]?.amount ?? 0),
    };

    return (
        <div className="space-y-8 pb-16 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <BlurFade delay={0.1}>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-2xl font-black text-slate-900 flex items-center gap-3">
                            Money Requests
                            <div className="p-1.5 bg-brand-100 rounded-lg">
                                <Wallet className="h-5 w-5 text-brand-600" />
                            </div>
                        </h1>
                        <p className="text-slate-600 text-base mt-1 font-medium">Request payouts and track your withdrawal history.</p>
                    </div>
                    <button
                        onClick={() => {
                            if (subBlocked) {
                                toast.error("Please activate your seller subscription to request a withdrawal.");
                                return;
                            }
                            setIsModalOpen(true);
                        }}
                        className="px-6 py-3 bg-slate-900 text-white rounded-2xl text-xs font-black uppercase tracking-widest hover:bg-slate-800 transition-all shadow-xl active:scale-95 flex items-center gap-2 group"
                    >
                        <ArrowUpRight className="h-4 w-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                        New Request
                    </button>
                </div>
            </BlurFade>

            {/* Seller Subscription status (withdrawals need an active subscription) */}
            {subState?.required && (
                <div className={cn(
                    "flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border",
                    subState.isActive ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"
                )}>
                    <div>
                        <p className={cn("text-sm font-black", subState.isActive ? "text-emerald-800" : "text-amber-800")}>
                            {subState.isActive ? "Seller Subscription Active" : subState.status === "expired" ? "Seller Subscription Expired" : "Seller Subscription Required"}
                        </p>
                        <p className="text-xs font-medium text-slate-600 mt-0.5">
                            {subState.isActive
                                ? `Valid until ${new Date(subState.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}. You can request withdrawals.`
                                : `Pay ₹${subState.fee} for ${subState.validityDays} days to request withdrawals.`}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={handlePaySubscription}
                        disabled={isPayingSub}
                        className={cn(
                            "px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider text-white transition-all disabled:opacity-60",
                            subState.isActive ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"
                        )}
                    >
                        {isPayingSub ? "Please wait..." : subState.isActive ? `Renew • ₹${subState.fee}` : `Pay & Activate • ₹${subState.fee}`}
                    </button>
                </div>
            )}

            {/* Commission Wallet: seller pays admin commission per sale; auto-suspend when empty */}
            {commission && (
                <Card className="p-5 sm:p-6 border-none shadow-sm ring-1 ring-slate-100 bg-white space-y-4">
                    {commission.walletSuspended && (
                        <div className="flex items-start gap-3 p-4 rounded-2xl bg-rose-50 border border-rose-200">
                            <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="text-sm font-black text-rose-800">Shop suspended: wallet balance exhausted</p>
                                <p className="text-xs font-medium text-rose-700 mt-0.5">Recharge your wallet to pay commission. Your shop will be activated automatically after recharge.</p>
                            </div>
                        </div>
                    )}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-black text-slate-900">Commission Wallet</h2>
                            <p className="text-xs font-medium text-slate-600 mt-0.5">
                                Admin commission on every sale (cash / online / wallet) is deducted from this wallet.
                                {Number(commission.minBalance) > 0 ? ` Keep at least ${inrC(commission.minBalance)} to stay active.` : ' Your shop stays active while the balance is above ₹0.'}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setIsRechargeOpen(true)}
                            className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider text-white bg-emerald-600 hover:bg-emerald-700 transition-all shrink-0"
                        >
                            + Recharge Wallet
                        </button>
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        {[
                            { label: 'Wallet Balance', value: inrC(commission.walletBalance), tone: commission.walletBalance > Number(commission.minBalance || 0) ? 'text-slate-900' : 'text-rose-600' },
                            { label: 'Commission Paid (Total)', value: inrC(commission.totalCommission), tone: 'text-amber-600' },
                            { label: 'Commission Paid (Today)', value: inrC(commission.todayCommission), tone: 'text-amber-600' },
                            { label: 'Can Withdraw', value: inrC(commission.withdrawable), tone: 'text-emerald-600' },
                        ].map((b) => (
                            <div key={b.label} className="p-4 rounded-2xl bg-slate-50 border border-slate-100">
                                <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest">{b.label}</p>
                                <p className={cn("text-xl font-black mt-1", b.tone)}>{b.value}</p>
                            </div>
                        ))}
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left min-w-[600px]">
                            <thead>
                                <tr className="bg-slate-50/50">
                                    <th className="px-4 py-3 text-[10px] font-black text-slate-600 uppercase tracking-widest">Date</th>
                                    <th className="px-4 py-3 text-[10px] font-black text-slate-600 uppercase tracking-widest">Details</th>
                                    <th className="px-4 py-3 text-[10px] font-black text-slate-600 uppercase tracking-widest">Payment</th>
                                    <th className="px-4 py-3 text-[10px] font-black text-slate-600 uppercase tracking-widest">Sale Amount</th>
                                    <th className="px-4 py-3 text-[10px] font-black text-slate-600 uppercase tracking-widest text-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {(commission.items || []).length === 0 ? (
                                    <tr><td colSpan={5} className="px-4 py-8 text-center text-sm font-medium text-slate-600">No commission yet.</td></tr>
                                ) : commission.items.map((t) => (
                                    <tr key={t.id}>
                                        <td className="px-4 py-3 text-xs font-bold text-slate-600">{new Date(t.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                                        <td className="px-4 py-3 text-sm font-black text-slate-900">
                                            {t.type === 'Wallet Recharge' ? 'Wallet Recharge' : `Commission • Order #${t.orderId || '-'}`}
                                            {t.type !== 'Wallet Recharge' && t.commissionValue !== null && t.commissionValue !== undefined && (
                                                <span className="ml-2 text-[10px] font-bold text-slate-500">({t.commissionType === 'fixed' ? `₹${t.commissionValue} fixed` : `${t.commissionValue}%`})</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-xs font-bold text-slate-600">{t.type === 'Wallet Recharge' ? 'Razorpay' : (t.paymentMode || '-')}</td>
                                        <td className="px-4 py-3 text-xs font-bold text-slate-600">{t.saleAmount !== null && t.saleAmount !== undefined ? inrC(t.saleAmount) : '-'}</td>
                                        <td className={cn("px-4 py-3 text-sm font-black text-right", t.amount < 0 ? "text-rose-600" : "text-emerald-600")}>
                                            {t.amount < 0 ? '- ' : '+ '}{inrC(Math.abs(t.amount))}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {Number(commission.total || 0) > Number(commission.limit || 10) && (
                        <div className="flex items-center justify-end gap-2">
                            <button type="button" disabled={commissionPage <= 1} onClick={() => setCommissionPage((p) => p - 1)} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold disabled:opacity-40">Prev</button>
                            <span className="text-xs font-bold text-slate-600">Page {commissionPage} / {Math.max(1, Math.ceil(commission.total / commission.limit))}</span>
                            <button type="button" disabled={commissionPage >= Math.ceil(commission.total / commission.limit)} onClick={() => setCommissionPage((p) => p + 1)} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold disabled:opacity-40">Next</button>
                        </div>
                    )}
                </Card>
            )}

            {/* Stats Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                {[
                    { label: 'Available Balance', value: `₹${balances.available.toLocaleString()}`, icon: Wallet, color: 'emerald', sub: 'Ready to withdraw' },
                    { label: 'On Hold', value: `₹${balances.onHold.toLocaleString()}`, icon: Clock, color: 'blue', sub: 'Return window open' },
                    { label: 'Withdrawal Pending', value: `₹${balances.pending.toLocaleString()}`, icon: History, color: 'amber', sub: 'Awaiting approval' },
                    { label: 'Last Withdrawal', value: `₹${balances.lastWithdrawal.toLocaleString()}`, icon: CheckCircle2, color: 'indigo', sub: 'Sent to bank' },
                ].map((stat, i) => (
                    <BlurFade key={i} delay={0.2 + i * 0.1}>
                        <Card className="p-6 border-none shadow-sm ring-1 ring-slate-100 hover:ring-brand-200 transition-all bg-white group relative overflow-hidden">
                            <div className="relative z-10">
                                <div className={cn(
                                    "h-10 w-10 rounded-xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110",
                                    stat.color === 'emerald' ? 'bg-emerald-50 text-emerald-600' :
                                    stat.color === 'blue' ? 'bg-brand-50 text-brand-600' :
                                    stat.color === 'indigo' ? 'bg-brand-50 text-brand-600' : 
                                    'bg-amber-50 text-amber-600'
                                )}>
                                    <stat.icon className="h-5 w-5" />
                                </div>
                                <p className="text-xs font-black text-slate-600 uppercase tracking-widest mb-1">{stat.label}</p>
                                <h3 className="text-3xl font-black text-slate-900 tracking-tight">{stat.value}</h3>
                                <p className="text-xs font-bold text-slate-600 mt-2 flex items-center gap-1.5 uppercase">
                                    <span className="w-1 h-3 rounded-full bg-slate-100" />
                                    {stat.sub}
                                </p>
                            </div>
                            <div className="absolute -bottom-4 -right-4 opacity-[0.03] group-hover:opacity-[0.08] transition-opacity">
                                <stat.icon className="h-24 w-24" />
                            </div>
                        </Card>
                    </BlurFade>
                ))}
            </div>

            {/* History Table */}
            <BlurFade delay={0.5}>
                <Card className="border-none shadow-xl ring-1 ring-slate-100 overflow-hidden bg-white rounded-3xl">
                    <div className="p-4 sm:p-6 border-b border-slate-50 flex flex-col md:flex-row justify-between items-center gap-3 sm:gap-4">
                        <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
                            <History className="h-5 w-5 text-brand-500" />
                            Withdrawal History
                        </h2>
                        <div className="relative w-full md:w-64 group">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-600 group-focus-within:text-brand-500 transition-colors" />
                            <input
                                type="text"
                                placeholder="Search ID or Status..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border-none rounded-xl text-xs font-semibold outline-none focus:ring-2 focus:ring-brand-500/10 transition-all"
                            />
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left min-w-[640px]">
                            <thead>
                                <tr className="bg-slate-50/50">
                                    <th className="px-8 py-4 text-xs font-black text-slate-600 uppercase tracking-widest">Request Details</th>
                                    <th className="px-8 py-4 text-xs font-black text-slate-600 uppercase tracking-widest">Amount</th>
                                    <th className="px-8 py-4 text-xs font-black text-slate-600 uppercase tracking-widest text-center">Status</th>
                                    <th className="px-8 py-4 text-xs font-black text-slate-600 uppercase tracking-widest text-right">Method</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-50">
                                {filteredHistory.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="px-8 py-12 text-center text-slate-600 text-sm font-medium">
                                            {withdrawalHistory.length === 0 ? "No withdrawal requests yet." : "No matches for your search."}
                                        </td>
                                    </tr>
                                ) : paginatedHistory.map((item, idx) => (
                                    <tr key={item.id || item.ref || item.reference || `wd-${idx}`} className="group hover:bg-slate-50/50 transition-all">
                                        <td className="px-8 py-5">
                                            <p className="text-sm font-black text-slate-900">{item.id}</p>
                                            <p className="text-xs font-bold text-slate-600 mt-0.5 uppercase tracking-tighter">{item.date} • {item.time}</p>
                                        </td>
                                        <td className="px-8 py-5">
                                            <p className="text-sm font-black text-slate-900">₹{Math.abs(item.amount).toLocaleString()}</p>
                                        </td>
                                        <td className="px-8 py-5 text-center">
                                            <Badge
                                                variant={item.status === 'Settled' ? 'success' : (item.status === 'Pending' || item.status === 'Processing') ? 'warning' : 'danger'}
                                                className="text-[8px] font-black px-2.5 py-0.5 uppercase tracking-widest rounded-lg"
                                            >
                                                {item.status === 'Settled' ? <CheckCircle2 className="h-3 w-3 mr-1" /> : (item.status === 'Pending' || item.status === 'Processing') ? <Clock className="h-3 w-3 mr-1" /> : <XCircle className="h-3 w-3 mr-1" />}
                                                {item.status}
                                            </Badge>
                                            {item.reason && <p className="text-[9px] text-rose-500 font-bold mt-1 uppercase italic">{item.reason}</p>}
                                        </td>
                                        <td className="px-8 py-5 text-right">
                                            <p className="text-xs font-bold text-slate-600">{item.customer}</p>
                                            <button
                                                type="button"
                                                onClick={() => handleDownloadReceipt(item)}
                                                className="text-[10px] font-black text-brand-500 hover:text-brand-600 mt-1 uppercase tracking-widest flex items-center gap-1 justify-end ml-auto"
                                            >
                                                Receipt <Download className="h-3 w-3" />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {filteredHistory.length > 0 && (
                        <div className="p-4 sm:p-5 border-t border-slate-50 bg-slate-50/40">
                            <Pagination
                                page={page}
                                totalPages={Math.max(1, Math.ceil(filteredHistory.length / pageSize))}
                                total={filteredHistory.length}
                                pageSize={pageSize}
                                onPageChange={(newPage) => setPage(newPage)}
                                onPageSizeChange={(newSize) => {
                                    setPageSize(newSize);
                                    setPage(1);
                                }}
                                loading={loading}
                            />
                        </div>
                    )}
                </Card>
            </BlurFade>

            {/* Request Modal */}
            <Modal
                isOpen={isModalOpen}
                onClose={() => !isSubmitting && setIsModalOpen(false)}
                title="Request Withdrawal"
            >
                <form onSubmit={handleSubmitRequest} className="space-y-6 py-4">
                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 flex items-center justify-between">
                        <div>
                            <p className="text-xs font-black text-slate-600 uppercase tracking-widest mb-1">Available to Withdraw</p>
                            <h4 className="text-2xl font-black text-brand-600">₹{balances.available.toLocaleString()}</h4>
                        </div>
                        <div className="h-12 w-12 bg-white rounded-xl flex items-center justify-center shadow-sm">
                            <Info className="h-6 w-6 text-slate-300" />
                        </div>
                    </div>

                    <div className="space-y-4">
                        <div>
                            <label className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 block ml-1">Enter Amount</label>
                            <div className="relative group">
                                <span className="absolute left-5 top-1/2 -translate-y-1/2 text-2xl font-black text-slate-300 group-focus-within:text-brand-500 transition-colors">₹</span>
                                <input
                                    type="number"
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    placeholder="0.00"
                                    className="w-full pl-12 pr-6 py-4 bg-white ring-1 ring-slate-200 focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 rounded-2xl text-xl font-black outline-none transition-all placeholder:text-slate-200"
                                />
                            </div>
                        </div>

                        {/* Transfer type */}

                        <div className="grid grid-cols-3 gap-2">

                            {[

                                { id: 'bank_transfer', label: 'Bank Transfer' },

                                { id: 'wallet_to_wallet', label: 'Wallet to Wallet' },

                                { id: 'quick_transfer', label: `Quick Transfer (+${Number(settings?.withdrawalQuickTransferPercent ?? 2)}%)` },

                            ].map((opt) => (

                                <button

                                    key={opt.id}

                                    type="button"

                                    onClick={() => setTransferType(opt.id)}

                                    className={`px-2 py-2.5 rounded-xl border-2 text-[11px] font-bold leading-tight transition-all ${transferType === opt.id ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}

                                >

                                    {opt.label}

                                </button>

                            ))}

                        </div>

                        {/* Withdrawal deductions preview (percentages from Settings / DB) */}
                        {Number(amount) > 0 && (() => {
                            const a = Number(amount);
                            const tdsP = Number(settings?.withdrawalTdsPercent ?? 5);
                            const svcP = Number(settings?.withdrawalServiceChargePercent ?? 5);
                            const admP = Number(settings?.withdrawalAdminChargePercent ?? 15);
                            const qtP = transferType === 'quick_transfer' ? Number(settings?.withdrawalQuickTransferPercent ?? 2) : 0;
                            const r2 = (n) => Math.round(n * 100) / 100;
                            const tds = r2((a * tdsP) / 100), svc = r2((a * svcP) / 100), adm = r2((a * admP) / 100), qt = r2((a * qtP) / 100);
                            const net = r2(Math.max(0, a - tds - svc - adm - qt));
                            const f = (n) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
                            return (
                                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>TDS ({tdsP}%)</span><span>- {f(tds)}</span></div>
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Service Charge ({svcP}%)</span><span>- {f(svc)}</span></div>
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Admin Charge ({admP}%)</span><span>- {f(adm)}</span></div>
                                    {qt > 0 && (<div className="flex justify-between text-xs font-semibold text-slate-600"><span>Quick Transfer ({qtP}%)</span><span>- {f(qt)}</span></div>)}
                                    <div className="flex justify-between text-sm font-black text-emerald-700 pt-2 border-t border-slate-200"><span>You will receive</span><span>{f(net)}</span></div>
                                </div>
                            );
                        })()}

                        <div className="p-4 bg-brand-50/50 rounded-2xl border border-brand-100/50 space-y-3">
                            <p className="text-[10px] font-black text-brand-600 uppercase tracking-widest mb-1">Transfer Destination</p>
                            <div className="flex items-center gap-4">
                                <div className="h-10 w-10 bg-white rounded-xl flex items-center justify-center shadow-sm">
                                    <Building2 className="h-5 w-5 text-brand-400" />
                                </div>
                                <div className="flex-1">
                                    <p className="text-xs font-black text-slate-900 uppercase">HDFC Bank Limited</p>
                                    <p className="text-[10px] font-bold text-slate-600 uppercase tracking-tighter">Acct Ending in **** 4589</p>
                                </div>
                                <ArrowRight className="h-4 w-4 text-slate-300" />
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-col gap-3 pt-4">
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="w-full py-4 bg-slate-900 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-50 transition-all active:scale-95"
                        >
                            {isSubmitting ? <div className="h-4 w-4 border-2 border-white/20 border-t-white rounded-full animate-spin" /> : 'SUBMIT REQUEST'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setIsModalOpen(false)}
                            className="w-full py-2 text-xs font-black text-slate-600 uppercase tracking-widest hover:text-slate-600 transition-colors"
                        >
                            Nevermind, keep funds
                        </button>
                    </div>
                </form>
            </Modal>

            {/* Wallet Recharge Modal */}
            <Modal
                isOpen={isRechargeOpen}
                onClose={() => !isRecharging && setIsRechargeOpen(false)}
                title="Recharge Wallet"
            >
                <form onSubmit={handleRecharge} className="space-y-5 py-4">
                    <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100">
                        <p className="text-xs font-black text-slate-600 uppercase tracking-widest mb-1">Current Wallet Balance</p>
                        <h4 className="text-2xl font-black text-slate-900">{inrC(commission?.walletBalance)}</h4>
                    </div>
                    <div>
                        <label className="text-xs font-black text-slate-600 uppercase tracking-widest mb-2 block ml-1">Amount (min {inrC(commission?.minRecharge ?? 100)})</label>
                        <input
                            type="number"
                            min={commission?.minRecharge ?? 100}
                            value={rechargeAmount}
                            onChange={(e) => setRechargeAmount(e.target.value)}
                            placeholder="0"
                            className="w-full px-5 py-4 bg-white ring-1 ring-slate-200 focus:ring-2 focus:ring-brand-500/20 rounded-2xl text-xl font-black outline-none transition-all"
                        />
                        <div className="flex flex-wrap gap-2 mt-3">
                            {[500, 1000, 2000, 5000].map((v) => (
                                <button key={v} type="button" onClick={() => setRechargeAmount(String(v))} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700">₹{v}</button>
                            ))}
                        </div>
                    </div>
                    <button
                        type="submit"
                        disabled={isRecharging}
                        className="w-full py-4 bg-emerald-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-50 transition-all"
                    >
                        {isRecharging ? 'Please wait...' : 'Pay & Recharge'}
                    </button>
                </form>
            </Modal>
        </div>
    );
};

export default Withdrawals;
