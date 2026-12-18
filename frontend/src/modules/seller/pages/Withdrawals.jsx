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
    AlertCircle,
    Plus,
    Coins,
    CalendarDays,
    ArrowLeftRight,
    List,
    Lock,
    Send
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { motion, AnimatePresence } from 'framer-motion';
import { BlurFade } from "@/components/ui/blur-fade";
import { sellerApi } from "../services/sellerApi";
import { toast } from "sonner";
import { useSellerEarnings } from "../context/SellerEarningsContext";
import { useSettings } from "@core/context/SettingsContext";
import { useAuth } from "@core/context/AuthContext";
import Pagination from "@shared/components/ui/Pagination";
import WalletDepositSection from "@shared/components/wallet/WalletDepositSection";

// New shop (onboarding fee still due): same minimum as the signup Add Money step
const SELLER_SIGNUP_MIN_DEPOSIT = 500;

// Add money by bank transfer (receipt + UTR, credited after admin verification)
const depositApi = {
    list: sellerApi.getWalletDeposits,
    submit: sellerApi.submitWalletDeposit,
    receipt: sellerApi.getWalletDepositReceipt,
};

const inrC = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const Withdrawals = () => {
    const { earningsData: data, earningsLoading: loading, refreshEarnings } = useSellerEarnings();
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [amount, setAmount] = useState('');
    const { settings } = useSettings();
    const { refreshUser, user } = useAuth();
    // New shop: onboarding fee is deducted from this wallet, then admin approves the shop.
    const onboardingFeeDue = user?.applicationStatus === 'pending' && user?.onboardingPayment?.status === 'due';
    // Money is added by bank transfer (Add Money section on this page).
    const openAddMoney = () => {
        document.getElementById('wallet-add-money')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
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

    // Subscription is paid from the seller wallet (client requirement).
    const handlePaySubscription = async () => {
        const fee = Number(subState?.fee || 0);
        if (commission && Number(commission.walletBalance || 0) < fee) {
            toast.error(`Not enough wallet balance. Please add money to your wallet to pay the ₹${fee} subscription.`);
            openAddMoney();
            return;
        }
        setIsPayingSub(true);
        try {
            const res = await sellerApi.paySubscriptionFromWallet();
            const r = res.data?.result || {};
            setSubState(r);
            toast.success(r.exempt ? "Subscription is not required right now." : (r.changed === "activated" ? "Subscription paid from wallet! Your shop is active again." : "Subscription paid from wallet!"));
            await loadCommission(1);
            setCommissionPage(1);
            refreshEarnings();
            refreshUser?.(); // shop may be active again → unlock the dashboard
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to pay subscription");
            await loadSubscription();
        } finally {
            setIsPayingSub(false);
        }
    };
    // ---- Commission wallet (seller pays admin commission per sale; auto-suspend when empty) ----
    const [commission, setCommission] = useState(null);
    const [commissionPage, setCommissionPage] = useState(1);

    const loadCommission = async (p = commissionPage) => {
        try {
            const res = await sellerApi.getCommissionSummary({ page: p, limit: 10 });
            setCommission(res.data?.result || null);
        } catch {
            setCommission(null);
        }
    };
    useEffect(() => { loadCommission(commissionPage); }, [commissionPage]); // eslint-disable-line react-hooks/exhaustive-deps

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

    const commissionDetails = (t) =>
        t.type === 'Wallet Recharge' ? 'Wallet Recharge' : t.type === 'Wallet Deposit' ? 'Wallet Deposit (Bank Transfer)' : t.type === 'Order Payment' ? `Wallet Payment • Order #${t.orderId || '-'}${t.status === 'Pending' ? ' (on hold till delivery OTP)' : t.status === 'Failed' ? ' (order cancelled)' : ''}` : t.type === 'Seller Subscription' ? 'Seller Subscription' : t.type === 'Seller Daily Subscription' ? 'Daily Subscription (order day)' : t.type === 'Seller Onboarding Fee' ? 'Onboarding Fee' : `Commission • Order #${t.orderId || '-'}`;
    const commissionPayment = (t) =>
        t.type === 'Wallet Recharge' ? 'Online Payment' : t.type === 'Wallet Deposit' ? 'Bank Transfer' : t.type === 'Order Payment' ? 'Customer Wallet' : (t.type === 'Seller Subscription' || t.type === 'Seller Daily Subscription' || t.type === 'Seller Onboarding Fee') ? 'Wallet' : (t.paymentMode || '-');
    const wdStatusCls = (status) =>
        status === 'Settled' ? 'bg-emerald-100 text-emerald-700' : (status === 'Pending' || status === 'Processing') ? 'bg-amber-100 text-amber-700' : 'bg-rose-100 text-rose-700';

    return (
        <div className="space-y-3 sm:space-y-5 pb-16 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <BlurFade delay={0.1}>
                <div className="space-y-3">
                    <div className="flex items-center gap-3">
                        <span className="h-11 w-11 sm:h-12 sm:w-12 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                            <Wallet className="h-6 w-6" />
                        </span>
                        <div className="min-w-0">
                            <h1 className="text-xl sm:text-3xl font-black text-slate-900 leading-tight">Money Requests</h1>
                            <p className="text-slate-600 text-xs sm:text-base font-medium">Request payouts and track your withdrawal history.</p>
                        </div>
                    </div>
                    <button
                        onClick={() => {
                            if (subBlocked) {
                                toast.error("Please activate your seller subscription to request a withdrawal.");
                                return;
                            }
                            setIsModalOpen(true);
                        }}
                        className="w-full py-3 bg-slate-900 text-white rounded-xl text-xs sm:text-sm font-black uppercase tracking-widest hover:bg-slate-800 transition-all shadow-lg active:scale-[0.99] flex items-center justify-center gap-2"
                    >
                        <Plus className="h-4 w-4" />
                        New Request
                    </button>
                </div>
            </BlurFade>

            {/* Fee totals (DB): onboarding fee / commission / subscription */}
            {commission && (
                <div className="grid grid-cols-3 gap-2 sm:gap-4">
                    {[
                        { label: 'Seller On Boarding Fees', value: inrC(commission.totalOnboardingFee), icon: Building2, card: 'bg-violet-50 border-violet-200', iconCls: 'bg-violet-100 text-violet-600' },
                        { label: 'Seller Commission', value: inrC(commission.totalCommission), icon: Coins, card: 'bg-orange-50 border-orange-200', iconCls: 'bg-orange-100 text-orange-600' },
                        { label: 'Seller Subscription', value: inrC(commission.totalSubscription), icon: CalendarDays, card: 'bg-sky-50 border-sky-200', iconCls: 'bg-sky-100 text-sky-600' },
                    ].map((c) => (
                        <div key={c.label} className={cn("rounded-2xl border p-2.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0", c.card)}>
                            <span className={cn("h-8 w-8 sm:h-10 sm:w-10 rounded-xl flex items-center justify-center shrink-0", c.iconCls)}>
                                <c.icon className="h-4 w-4 sm:h-5 sm:w-5" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-[9px] sm:text-xs font-black text-slate-700 uppercase tracking-wide leading-tight">{c.label}</p>
                                <h3 className="text-sm sm:text-2xl font-black text-slate-900 tracking-tight truncate">{c.value}</h3>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Commission Wallet: seller pays admin commission per sale; auto-suspend when empty */}
            {commission && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 sm:p-5 space-y-3 sm:space-y-4">
                    {commission.walletSuspended && (
                        <div className="flex items-start gap-3 p-3 sm:p-4 rounded-xl bg-rose-50 border border-rose-200">
                            <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                                <p className="text-sm font-black text-rose-800">Shop suspended: please recharge your wallet</p>
                                <p className="text-xs font-medium text-rose-700 mt-0.5">{commission.suspendReason || 'Recharge your wallet to pay commission.'} Your shop will be activated automatically after recharge.</p>
                            </div>
                        </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                            <span className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                <Wallet className="h-5 w-5" />
                            </span>
                            <div className="min-w-0">
                                <h2 className="text-sm sm:text-base font-black text-slate-900">Commission Wallet</h2>
                                <p className="text-[11px] sm:text-xs font-medium text-slate-600 mt-0.5">
                                    Admin commission on every sale (cash / online / wallet) is deducted from this wallet.
                                    {Number(commission.minBalance) > 0 ? ` Keep at least ${inrC(commission.minBalance)} to stay active.` : ' Your shop stays active while the balance is above ₹0.'}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={openAddMoney}
                            className="flex items-center gap-1 px-3 sm:px-4 py-2 rounded-lg text-[11px] sm:text-xs font-black uppercase tracking-wide text-white bg-emerald-600 hover:bg-emerald-700 transition-all shrink-0 whitespace-nowrap"
                        >
                            <Plus className="h-3.5 w-3.5" /> Add Money
                        </button>
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
                        {[
                            { label: 'Wallet Balance', value: inrC(commission.walletBalance), icon: Wallet, tone: commission.walletBalance > Number(commission.minBalance || 0) ? 'text-slate-900' : 'text-rose-600' },
                            { label: 'Commission Paid (Total)', value: inrC(commission.totalCommission), icon: Coins, tone: 'text-amber-600' },
                            { label: 'Commission Paid (Today)', value: inrC(commission.todayCommission), icon: CalendarDays, tone: 'text-amber-600' },
                            { label: 'Can Withdraw', value: inrC(commission.withdrawable), icon: ArrowLeftRight, tone: 'text-emerald-600' },
                        ].map((b) => (
                            <div key={b.label} className="flex items-center gap-2 sm:gap-3 p-2.5 sm:p-3 rounded-xl bg-sky-50/60 border border-sky-100 min-w-0">
                                <b.icon className="h-5 w-5 text-slate-600 shrink-0" />
                                <div className="min-w-0">
                                    <p className="text-[10px] sm:text-xs font-semibold text-slate-600 leading-tight">{b.label}</p>
                                    <p className={cn("text-base sm:text-xl font-black leading-tight truncate", b.tone)}>{b.value}</p>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Transaction History (wallet entries) */}
                    <div>
                        <div className="flex items-center gap-2 mb-2">
                            <List className="h-5 w-5 text-slate-700" />
                            <h3 className="text-sm sm:text-base font-black text-slate-900">Transaction History</h3>
                        </div>
                        <div className="rounded-xl border border-slate-100 overflow-hidden">
                            <table className="w-full table-fixed sm:table-auto text-left">
                                <thead>
                                    <tr className="bg-slate-50">
                                        <th className="px-2 sm:px-4 py-2.5 text-[10px] font-black text-slate-600 uppercase tracking-wider w-[72px] sm:w-auto">Date</th>
                                        <th className="px-2 sm:px-4 py-2.5 text-[10px] font-black text-slate-600 uppercase tracking-wider">Details</th>
                                        <th className="hidden sm:table-cell px-4 py-2.5 text-[10px] font-black text-slate-600 uppercase tracking-wider">Payment</th>
                                        <th className="hidden sm:table-cell px-4 py-2.5 text-[10px] font-black text-slate-600 uppercase tracking-wider">Sale Amount</th>
                                        <th className="px-2 sm:px-4 py-2.5 text-[10px] font-black text-slate-600 uppercase tracking-wider text-right w-[86px] sm:w-auto">Amount</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {(commission.items || []).length === 0 ? (
                                        <tr><td colSpan={5} className="px-4 py-8 text-center text-sm font-medium text-slate-600">No commission yet.</td></tr>
                                    ) : commission.items.map((t) => (
                                        <tr key={t.id} className="align-top sm:align-middle">
                                            <td className="px-2 sm:px-4 py-2.5 text-[11px] sm:text-xs font-bold text-slate-600">
                                                <span className="sm:hidden">{new Date(t.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</span>
                                                <span className="hidden sm:inline">{new Date(t.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                                            </td>
                                            <td className="px-2 sm:px-4 py-2.5 min-w-0">
                                                <p className="text-xs sm:text-sm font-bold text-slate-900 break-words">
                                                    {commissionDetails(t)}
                                                    {t.type === 'Seller Commission' && t.commissionValue !== null && t.commissionValue !== undefined && (
                                                        <span className="ml-1.5 text-[10px] font-bold text-slate-500">({t.commissionType === 'fixed' ? `₹${t.commissionValue} fixed` : `${t.commissionValue}%`})</span>
                                                    )}
                                                </p>
                                                <p className="sm:hidden text-[10px] font-semibold text-slate-500 mt-0.5">
                                                    {commissionPayment(t)}
                                                    {t.saleAmount !== null && t.saleAmount !== undefined ? ` • Sale ${inrC(t.saleAmount)}` : ''}
                                                    {' • '}{new Date(t.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                                                </p>
                                            </td>
                                            <td className="hidden sm:table-cell px-4 py-2.5 text-xs font-bold text-slate-600">{commissionPayment(t)}</td>
                                            <td className="hidden sm:table-cell px-4 py-2.5 text-xs font-bold text-slate-600">{t.saleAmount !== null && t.saleAmount !== undefined ? inrC(t.saleAmount) : '-'}</td>
                                            <td className={cn("px-2 sm:px-4 py-2.5 text-xs sm:text-sm font-black text-right whitespace-nowrap", t.status === "Pending" || t.status === "Failed" ? "text-slate-400" : t.amount < 0 ? "text-rose-600" : "text-emerald-600")}>
                                                {t.amount < 0 ? '- ' : '+ '}{inrC(Math.abs(t.amount))}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {Number(commission.total || 0) > Number(commission.limit || 10) && (
                            <div className="flex items-center justify-end gap-2 mt-3">
                                <button type="button" disabled={commissionPage <= 1} onClick={() => setCommissionPage((p) => p - 1)} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold disabled:opacity-40">Prev</button>
                                <span className="text-xs font-bold text-slate-600">Page {commissionPage} / {Math.max(1, Math.ceil(commission.total / commission.limit))}</span>
                                <button type="button" disabled={commissionPage >= Math.ceil(commission.total / commission.limit)} onClick={() => setCommissionPage((p) => p + 1)} className="px-3 py-1.5 rounded-lg bg-slate-100 text-xs font-bold disabled:opacity-40">Next</button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Add money by bank transfer */}
            {onboardingFeeDue && (
                <div className="flex items-start gap-3 p-3 sm:p-4 rounded-2xl bg-amber-50 border border-amber-200">
                    <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                        <p className="text-sm font-black text-amber-800">Onboarding fee due: {inrC(user?.onboardingPayment?.amount || 0)}</p>
                        <p className="text-xs font-medium text-amber-700 mt-0.5">Add money to your wallet below (bank transfer). After admin verifies it, the onboarding fee is deducted automatically and admin then approves your shop.</p>
                    </div>
                </div>
            )}

            <div id="wallet-add-money" className="scroll-mt-24">
                <WalletDepositSection api={depositApi} minDeposit={onboardingFeeDue ? Math.max(SELLER_SIGNUP_MIN_DEPOSIT, Number(user?.onboardingPayment?.amount || 0)) : 1} onCredited={() => { loadCommission(1); refreshUser?.(); }} />
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-3 gap-2 sm:gap-4">
                {[
                    { label: 'Available Balance', value: `₹${balances.available.toLocaleString()}`, icon: Wallet, card: 'bg-emerald-50 border-emerald-200', iconCls: 'bg-emerald-100 text-emerald-600', pill: 'bg-emerald-100 text-emerald-700', sub: 'Ready to withdraw' },
                    { label: 'On Hold', value: `₹${balances.onHold.toLocaleString()}`, icon: Lock, card: 'bg-amber-50 border-amber-200', iconCls: 'bg-amber-100 text-amber-600', pill: 'bg-amber-100 text-amber-700', sub: 'Return window open' },
                    { label: 'Withdrawal Pending', value: `₹${balances.pending.toLocaleString()}`, icon: Clock, card: 'bg-violet-50 border-violet-200', iconCls: 'bg-violet-100 text-violet-600', pill: 'bg-violet-100 text-violet-700', sub: 'Awaiting approval' },
                ].map((stat, i) => (
                    <BlurFade key={i} delay={0.2 + i * 0.1} className="h-full">
                        <div className={cn("h-full rounded-2xl border p-2.5 sm:p-4 flex flex-col justify-between gap-2", stat.card)}>
                            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
                                <span className={cn("h-8 w-8 sm:h-10 sm:w-10 rounded-xl flex items-center justify-center shrink-0", stat.iconCls)}>
                                    <stat.icon className="h-4 w-4 sm:h-5 sm:w-5" />
                                </span>
                                <div className="min-w-0">
                                    <p className="text-[9px] sm:text-xs font-black text-slate-700 uppercase tracking-wide leading-tight">{stat.label}</p>
                                    <h3 className="text-sm sm:text-2xl font-black text-slate-900 tracking-tight truncate">{stat.value}</h3>
                                </div>
                            </div>
                            <p className={cn("text-center px-1.5 py-1 rounded-md text-[8px] sm:text-[11px] font-black uppercase tracking-wide leading-tight", stat.pill)}>
                                {stat.sub}
                            </p>
                        </div>
                    </BlurFade>
                ))}
            </div>
            <BlurFade delay={0.5}>
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-3 sm:p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="h-10 w-10 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                            <Building2 className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                            <p className="text-[10px] sm:text-xs font-black text-slate-700 uppercase tracking-wide">Last Withdrawal</p>
                            <h3 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight">₹{balances.lastWithdrawal.toLocaleString()}</h3>
                        </div>
                    </div>
                    <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-100 text-indigo-700 text-[10px] sm:text-xs font-black uppercase tracking-wide shrink-0">
                        <Send className="h-3.5 w-3.5" /> Sent to bank
                    </span>
                </div>
            </BlurFade>

            {/* History Table */}
            <BlurFade delay={0.5}>
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="p-3 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row justify-between md:items-center gap-3">
                        <h2 className="text-sm sm:text-lg font-black text-slate-900 flex items-center gap-2">
                            <History className="h-5 w-5 text-sky-600" />
                            Withdrawal History
                        </h2>
                        <div className="relative w-full md:w-64 group">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 group-focus-within:text-primary transition-colors" />
                            <input
                                type="text"
                                placeholder="Search ID or Status..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold outline-none focus:ring-2 focus:ring-primary/10 transition-all"
                            />
                        </div>
                    </div>

                    {/* Mobile list */}
                    <div className="md:hidden divide-y divide-slate-100">
                        {filteredHistory.length === 0 ? (
                            <p className="px-4 py-10 text-center text-slate-600 text-sm font-medium">
                                {withdrawalHistory.length === 0 ? "No withdrawal requests yet." : "No matches for your search."}
                            </p>
                        ) : paginatedHistory.map((item, idx) => (
                            <div key={item.id || item.ref || item.reference || `wd-m-${idx}`} className="px-3 py-3 flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="text-[13px] font-bold text-slate-900 truncate">{item.id}</p>
                                    <p className="text-[10px] font-semibold text-slate-500 mt-0.5">{item.date} • {item.time}</p>
                                    <p className="text-[10px] font-semibold text-slate-500">{item.customer}</p>
                                    {item.reason && <p className="text-[10px] text-rose-500 font-bold mt-0.5 italic">{item.reason}</p>}
                                </div>
                                <div className="flex flex-col items-end gap-1 shrink-0">
                                    <p className="text-sm font-black text-slate-900">₹{Math.abs(item.amount).toLocaleString()}</p>
                                    <span className={cn("px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide", wdStatusCls(item.status))}>{item.status}</span>
                                    <button
                                        type="button"
                                        onClick={() => handleDownloadReceipt(item)}
                                        className="text-[10px] font-black text-sky-600 uppercase tracking-wide flex items-center gap-1"
                                    >
                                        Receipt <Download className="h-3 w-3" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Desktop table */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left">
                            <thead>
                                <tr className="bg-slate-50">
                                    <th className="px-5 py-3 text-[11px] font-black text-slate-600 uppercase tracking-wider">Request Details</th>
                                    <th className="px-5 py-3 text-[11px] font-black text-slate-600 uppercase tracking-wider">Amount</th>
                                    <th className="px-5 py-3 text-[11px] font-black text-slate-600 uppercase tracking-wider text-center">Status</th>
                                    <th className="px-5 py-3 text-[11px] font-black text-slate-600 uppercase tracking-wider text-right">Method</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filteredHistory.length === 0 ? (
                                    <tr>
                                        <td colSpan={4} className="px-6 py-12 text-center text-slate-600 text-sm font-medium">
                                            {withdrawalHistory.length === 0 ? "No withdrawal requests yet." : "No matches for your search."}
                                        </td>
                                    </tr>
                                ) : paginatedHistory.map((item, idx) => (
                                    <tr key={item.id || item.ref || item.reference || `wd-${idx}`} className="group hover:bg-slate-50/60 transition-all">
                                        <td className="px-5 py-3.5">
                                            <p className="text-sm font-bold text-slate-900">{item.id}</p>
                                            <p className="text-xs font-semibold text-slate-500 mt-0.5">{item.date} • {item.time}</p>
                                        </td>
                                        <td className="px-5 py-3.5">
                                            <p className="text-sm font-black text-slate-900">₹{Math.abs(item.amount).toLocaleString()}</p>
                                        </td>
                                        <td className="px-5 py-3.5 text-center">
                                            <span className={cn("inline-flex items-center px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wide", wdStatusCls(item.status))}>
                                                {item.status === 'Settled' ? <CheckCircle2 className="h-3 w-3 mr-1" /> : (item.status === 'Pending' || item.status === 'Processing') ? <Clock className="h-3 w-3 mr-1" /> : <XCircle className="h-3 w-3 mr-1" />}
                                                {item.status}
                                            </span>
                                            {item.reason && <p className="text-[10px] text-rose-500 font-bold mt-1 italic">{item.reason}</p>}
                                        </td>
                                        <td className="px-5 py-3.5 text-right">
                                            <p className="text-xs font-bold text-slate-600">{item.customer}</p>
                                            <button
                                                type="button"
                                                onClick={() => handleDownloadReceipt(item)}
                                                className="text-[10px] font-black text-sky-600 hover:text-sky-700 mt-1 uppercase tracking-wide flex items-center gap-1 justify-end ml-auto"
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
                        <div className="p-2 sm:p-4 border-t border-slate-100 bg-slate-50/40 overflow-x-auto">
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
                </div>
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
                            {/* Same amount the server allows (wallet balance incl. recharge − min balance) */}
                            <h4 className="text-2xl font-black text-brand-600">{commission ? inrC(commission.withdrawable) : `₹${balances.available.toLocaleString()}`}</h4>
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

                        <div className="grid grid-cols-2 gap-2">

                            {[

                                { id: 'bank_transfer', label: 'Bank Transfer' },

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

                        {/* Seller withdrawal: no TDS / service / admin charge. Only Quick Transfer % (from Settings / DB). */}
                        {Number(amount) > 0 && (() => {
                            const a = Number(amount);
                            const qtP = transferType === 'quick_transfer' ? Number(settings?.withdrawalQuickTransferPercent ?? 2) : 0;
                            const r2 = (n) => Math.round(n * 100) / 100;
                            const qt = r2((a * qtP) / 100);
                            const net = r2(Math.max(0, a - qt));
                            const f = (n) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
                            return (
                                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                                    {qt > 0 ? (
                                        <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Quick Transfer ({qtP}%)</span><span>- {f(qt)}</span></div>
                                    ) : (
                                        <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Charges</span><span>₹0</span></div>
                                    )}
                                    <div className="flex justify-between text-sm font-black text-emerald-700 pt-2 border-t border-slate-200"><span>You will receive</span><span>{f(net)}</span></div>
                                </div>
                            );
                        })()}
                        {transferType === 'bank_transfer' && (
                            <p className="text-[11px] font-semibold text-slate-500 px-1">
                                Bank Transfer payout is done manually by the company within 2–3 working days.
                            </p>
                        )}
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

        </div>
    );
};

export default Withdrawals;
