import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowDownLeft, ChevronLeft, Wallet, ArrowRight, ShieldCheck } from 'lucide-react';
import { customerApi } from '../services/customerApi';
import { useToast } from '@shared/components/ui/Toast';
import { useSettings } from '@core/context/SettingsContext';
import { getStoredAuthToken } from '@core/utils/authStorage';
import { STORAGE_KEYS } from '@core/utils/storage';
import { api as laundryApi } from '@modules/laundry-app/api/client';

const TRANSFER_LABELS = { bank_transfer: 'Bank Transfer', wallet_to_wallet: 'Wallet to Wallet', quick_transfer: 'Quick Transfer' };
const CHANNEL_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'quick', label: 'Quick' },
    { id: 'ecom', label: 'Ecom' },
    { id: 'laundry', label: 'Laundry' },
];
const CHANNEL_BADGE = {
    quick: { label: 'Quick', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
    ecom: { label: 'Ecom', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
    laundry: { label: 'Laundry', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
    wallet: { label: 'Wallet', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};
const emptyPayout = { accountHolderName: '', accountNumber: '', ifsc: '', upiId: '' };

function buildUnifiedTransactions({ orders = [], walletTxs = [], laundryWallet = null, laundryOrders = [] }) {
    const orderItems = [];
    const seenOrderIds = new Set();
    const seenCheckoutIds = new Set();

    for (const o of orders) {
        const walletPaid = Number(o.paymentBreakdown?.walletAmount ?? o.pricing?.walletAmount ?? 0);
        const methodWallet = (o.payment?.method || '').toLowerCase() === 'wallet' || o.paymentMode === 'WALLET';
        if (!methodWallet && !(walletPaid > 0)) continue;

        const channel = (o.businessType === 'ecommerce' || o.seller?.businessType === 'ecommerce') ? 'ecom' : 'quick';
        const amount = walletPaid > 0 ? walletPaid : Number(o.pricing?.total ?? o.payableAmount ?? 0);
        if (o.orderId) seenOrderIds.add(o.orderId);
        if (o.checkoutGroupId) seenCheckoutIds.add(o.checkoutGroupId);

        orderItems.push({
            _id: `order-${o._id}`,
            type: 'debit',
            channel,
            title: channel === 'ecom' ? 'Ecom Order Payment' : 'Quick Order Payment',
            amount,
            date: o.createdAt,
            orderId: o.orderId,
        });
    }

    const txItems = [];
    for (const t of walletTxs) {
        // Withdrawals and Wallet Transfers already appear in their own cards above.
        if (t.txType === 'Withdrawal' || t.txType === 'Wallet Transfer') continue;
        if (t.orderId && seenOrderIds.has(t.orderId) && (t.txType === 'Wallet Payment' || t.txType === 'WALLET_PAYMENT' || t.txType === 'Order Payment')) {
            continue;
        }
        if (t.checkoutGroupId && seenCheckoutIds.has(t.checkoutGroupId) && (t.txType === 'Wallet Payment' || t.txType === 'WALLET_PAYMENT')) {
            continue;
        }
        const channel = t.channel || 'wallet';
        const title =
            t.txType === 'Bonus'
                ? 'MLM Bonus'
                : t.title || 'Wallet Transaction';
        txItems.push({
            _id: `tx-${t._id}`,
            type: t.type === 'credit' ? 'credit' : 'debit',
            channel,
            title,
            amount: Number(t.amount || 0),
            date: t.date,
            orderId: t.orderId || '',
        });
    }

    const laundryTxItems = [];
    const seenLaundryCodes = new Set();
    for (const lt of laundryWallet?.transactions ?? []) {
        const codeMatch = String(lt.detail || '').match(/[A-Z0-9-]{4,}/);
        if (codeMatch && (lt.type === 'spent' || /payment|order/i.test(lt.title || ''))) {
            seenLaundryCodes.add(codeMatch[0]);
        }
        const amt = Number(lt.amount || 0);
        laundryTxItems.push({
            _id: `laundry-tx-${lt.id}`,
            type: amt >= 0 || lt.type === 'earning' || lt.type === 'refund' ? 'credit' : 'debit',
            channel: 'laundry',
            title: lt.title || 'Laundry Wallet',
            amount: Math.abs(amt),
            date: lt.at,
            orderId: lt.detail || '',
        });
    }

    for (const lo of laundryOrders) {
        const walletPaid = Number(lo.bill?.walletDeduction ?? 0);
        const methodWallet = lo.payment === 'wallet';
        if (!methodWallet && !(walletPaid > 0)) continue;
        if (lo.code && seenLaundryCodes.has(lo.code)) continue;
        laundryTxItems.push({
            _id: `laundry-order-${lo.code}`,
            type: 'debit',
            channel: 'laundry',
            title: 'Laundry Order Payment',
            amount: walletPaid > 0 ? walletPaid : Number(lo.bill?.total ?? 0),
            date: lo.placedAt,
            orderId: lo.code,
        });
    }

    return [...orderItems, ...txItems, ...laundryTxItems].sort(
        (a, b) => new Date(b.date) - new Date(a.date),
    );
}

const formatDate = (d) => {
    if (!d) return '';
    const date = new Date(d);
    const now = new Date();
    const today = now.toDateString();
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === today) return `Today, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    return date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ', ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const WalletPage = ({ embedded = false, onBack, laundryMode = false } = {}) => {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const [balance, setBalance] = useState(0);
    const [balanceBreakdown, setBalanceBreakdown] = useState({ main: 0, laundry: 0 });
    const [mlmInfo, setMlmInfo] = useState({ totalEarning: 0, weeklyAccumulatedIncome: 0, hasTreeId: false });
    const [transactions, setTransactions] = useState([]);
    const [channelFilter, setChannelFilter] = useState('all');
    const [loading, setLoading] = useState(true);

    // ---- Withdrawal (Bank Transfer / Wallet to Wallet / Quick Transfer) ----
    const { settings } = useSettings();
    const [withdrawals, setWithdrawals] = useState([]);
    const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
    const [wdAmount, setWdAmount] = useState('');
    const [wdType, setWdType] = useState('bank_transfer');
    const [payout, setPayout] = useState(emptyPayout);
    const [isSubmittingWd, setIsSubmittingWd] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);

    // ---- Weekly subscription (same APIs as the Profile page: wallet or Razorpay) ----
    const [profileInfo, setProfileInfo] = useState(null);
    const [isPayingSub, setIsPayingSub] = useState(false);
    const subFee = Number(settings?.userWeeklySubscriptionFee ?? 50);
    const weeklySub = profileInfo?.weeklySubscription || {};
    const isSubActive = weeklySub.status === 'active' && weeklySub.expiresAt && new Date(weeklySub.expiresAt) > new Date();

    // ---- Laundry's own weekly subscription (separate record, same fee, laundry's own APIs) ----
    const [laundrySub, setLaundrySub] = useState(null);
    const reloadLaundrySub = () => {
        const token = getStoredAuthToken(STORAGE_KEYS.AUTH_CUSTOMER);
        if (!token) return;
        laundryApi('/subscription/status', { token }).then(setLaundrySub).catch(() => setLaundrySub(null));
    };
    useEffect(() => {
        if (laundryMode) reloadLaundrySub();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [laundryMode, reloadKey]);

    const effectiveSubFee = laundryMode ? Number(laundrySub?.currentFee ?? subFee) : subFee;
    const effectiveWeeklySub = laundryMode ? (laundrySub || {}) : weeklySub;
    const effectiveIsSubActive = laundryMode
        ? laundrySub?.status === 'active' && laundrySub?.expiresAt && new Date(laundrySub.expiresAt) > new Date()
        : isSubActive;

    const payLaundrySubscriptionFromWallet = async () => {
        const fee = Number(laundrySub?.currentFee ?? subFee);
        if (Number(balanceBreakdown.laundry || 0) < fee) {
            showToast(`Not enough laundry wallet balance (₹${Number(balanceBreakdown.laundry || 0).toFixed(2)}). Please pay online.`, 'error');
            return;
        }
        const token = getStoredAuthToken(STORAGE_KEYS.AUTH_CUSTOMER);
        setIsPayingSub(true);
        try {
            await laundryApi('/subscription/wallet-pay', { method: 'POST', token });
            showToast('Laundry weekly subscription activated!', 'success');
            setReloadKey((k) => k + 1);
        } catch (err) {
            showToast(err.message || 'Failed to pay from wallet', 'error');
        } finally {
            setIsPayingSub(false);
        }
    };

    const payLaundrySubscriptionOnline = async () => {
        const token = getStoredAuthToken(STORAGE_KEYS.AUTH_CUSTOMER);
        setIsPayingSub(true);
        try {
            if (!(await loadRazorpay())) {
                showToast('Payment gateway failed to load. Please check your internet connection.', 'error');
                setIsPayingSub(false);
                return;
            }
            const order = await laundryApi('/subscription/order', { method: 'POST', token });
            if (order.exempt) {
                showToast('No subscription fee is required right now.', 'info');
                setIsPayingSub(false);
                return;
            }
            if (!order.razorpayOrderId) throw new Error('Unable to create subscription order');
            const rzp = new window.Razorpay({
                key: order.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: Math.round(Number(order.amount || 0) * 100),
                currency: order.currency || 'INR',
                name: settings?.appName || 'Laundry Weekly Subscription',
                description: 'Laundry Weekly Subscription (Saturday-to-Saturday)',
                order_id: order.razorpayOrderId,
                prefill: { name: profileInfo?.name || 'Customer', contact: profileInfo?.phone || '' },
                theme: { color: '#f97316' },
                handler: async (pr) => {
                    try {
                        await laundryApi('/subscription/verify', {
                            method: 'POST',
                            token,
                            body: {
                                razorpay_order_id: pr.razorpay_order_id,
                                razorpay_payment_id: pr.razorpay_payment_id,
                                razorpay_signature: pr.razorpay_signature,
                            },
                        });
                        showToast('Laundry weekly subscription activated!', 'success');
                        setReloadKey((k) => k + 1);
                    } catch (err) {
                        showToast(err.message || 'Payment verification failed', 'error');
                    } finally {
                        setIsPayingSub(false);
                    }
                },
                modal: { ondismiss: () => setIsPayingSub(false) },
            });
            rzp.on('payment.failed', (resp) => {
                showToast(resp?.error?.description || 'Payment failed', 'error');
                setIsPayingSub(false);
            });
            rzp.open();
        } catch (err) {
            showToast(err.message || 'Failed to start payment', 'error');
            setIsPayingSub(false);
        }
    };

    const paySubscriptionFromWallet = async () => {
        if (Number(balanceBreakdown.main || 0) < subFee) {
            showToast(`Not enough wallet balance (₹${Number(balanceBreakdown.main || 0).toFixed(2)}). Please pay online.`, 'error');
            return;
        }
        setIsPayingSub(true);
        try {
            await customerApi.paySubscriptionFromWallet();
            showToast('Weekly subscription activated!', 'success');
            setReloadKey((k) => k + 1);
        } catch (err) {
            showToast(err?.response?.data?.message || 'Failed to pay from wallet', 'error');
        } finally {
            setIsPayingSub(false);
        }
    };

    const loadRazorpay = () => new Promise((resolve) => {
        if (window.Razorpay) return resolve(true);
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
    });

    const paySubscriptionOnline = async () => {
        setIsPayingSub(true);
        try {
            if (!(await loadRazorpay())) {
                showToast('Payment gateway failed to load. Please check your internet connection.', 'error');
                setIsPayingSub(false);
                return;
            }
            const res = await customerApi.createSubscriptionOrder({ phone: profileInfo?.phone });
            const r = res.data?.result || {};
            if (r.exempt) {
                showToast('No subscription fee is required right now.', 'info');
                setIsPayingSub(false);
                return;
            }
            if (!r.razorpayOrderId) throw new Error('Unable to create subscription order');
            const rzp = new window.Razorpay({
                key: r.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: Math.round(Number(r.amount || 0) * 100),
                currency: r.currency || 'INR',
                name: settings?.appName || 'Weekly Subscription',
                description: 'Weekly Subscription (Saturday-to-Saturday)',
                order_id: r.razorpayOrderId,
                prefill: { name: profileInfo?.name || 'Customer', contact: profileInfo?.phone || '' },
                theme: { color: '#f97316' },
                handler: async (pr) => {
                    try {
                        await customerApi.verifySubscriptionPayment({
                            razorpay_order_id: pr.razorpay_order_id,
                            razorpay_payment_id: pr.razorpay_payment_id,
                            razorpay_signature: pr.razorpay_signature,
                            phone: profileInfo?.phone,
                            customerId: profileInfo?._id || profileInfo?.id,
                        });
                        showToast('Weekly subscription activated!', 'success');
                        setReloadKey((k) => k + 1);
                    } catch (err) {
                        showToast(err?.response?.data?.message || 'Payment verification failed', 'error');
                    } finally {
                        setIsPayingSub(false);
                    }
                },
                modal: { ondismiss: () => setIsPayingSub(false) },
            });
            rzp.on('payment.failed', (resp) => {
                showToast(resp?.error?.description || 'Payment failed', 'error');
                setIsPayingSub(false);
            });
            rzp.open();
        } catch (err) {
            showToast(err?.response?.data?.message || err.message || 'Failed to start payment', 'error');
            setIsPayingSub(false);
        }
    };

    const handlePaySubFromWallet = laundryMode ? payLaundrySubscriptionFromWallet : paySubscriptionFromWallet;
    const handlePaySubOnline = laundryMode ? payLaundrySubscriptionOnline : paySubscriptionOnline;

    // ---- Wallet to Wallet transfer (MLM income, no charges) ----
    const [transferInfo, setTransferInfo] = useState(null);
    const [isTransferOpen, setIsTransferOpen] = useState(false);
    const [trPhone, setTrPhone] = useState('');
    const [trAmount, setTrAmount] = useState('');
    const [trRecipient, setTrRecipient] = useState(null);
    const [trBusy, setTrBusy] = useState(false);

    const loadTransferInfo = async () => {
        try {
            const res = await customerApi.getWalletTransferSummary();
            setTransferInfo(res.data?.result || null);
        } catch {
            setTransferInfo(null);
        }
    };
    useEffect(() => { loadTransferInfo(); }, [reloadKey]);

    const findRecipient = async () => {
        if (!/^[6-9]\d{9}$/.test(trPhone)) {
            showToast('Enter a valid 10-digit mobile number', 'error');
            return;
        }
        setTrBusy(true);
        try {
            const res = await customerApi.findTransferRecipient(trPhone);
            setTrRecipient(res.data?.result || null);
        } catch (err) {
            setTrRecipient(null);
            showToast(err?.response?.data?.message || 'User not found', 'error');
        } finally {
            setTrBusy(false);
        }
    };

    const submitTransfer = async (e) => {
        e.preventDefault();
        const amt = Number(trAmount);
        const max = Number(transferInfo?.transferable || 0);
        if (!trRecipient) { showToast('Find the user first', 'error'); return; }
        if (!amt || amt <= 0 || amt > max) {
            showToast(`Enter an amount up to ₹${max} (your MLM income)`, 'error');
            return;
        }
        setTrBusy(true);
        try {
            const res = await customerApi.walletTransfer({ toPhone: trPhone, amount: amt });
            showToast(res.data?.message || 'Transfer successful', 'success');
            setIsTransferOpen(false);
            setTrPhone(''); setTrAmount(''); setTrRecipient(null);
            setReloadKey((k) => k + 1);
        } catch (err) {
            showToast(err?.response?.data?.message || 'Transfer failed', 'error');
        } finally {
            setTrBusy(false);
        }
    };

    const loadWithdrawals = async () => {
        try {
            const res = await customerApi.getWithdrawals();
            const list = res.data?.results ?? res.data?.result ?? [];
            setWithdrawals(Array.isArray(list) ? list : []);
        } catch {
            setWithdrawals([]);
        }
    };
    useEffect(() => { loadWithdrawals(); }, [reloadKey]);

    const submitWithdrawal = async (e) => {
        e.preventDefault();
        const amt = Number(wdAmount);
        const mainBal = Number(balanceBreakdown.main || 0);
        if (!amt || amt <= 0 || amt > mainBal) {
            showToast(`Enter an amount up to your withdrawable balance (₹${mainBal.toFixed(2)})`, 'error');
            return;
        }
        const hasBank = payout.accountHolderName.trim().length >= 2 && /^\d{6,18}$/.test(payout.accountNumber.replace(/\s/g, '')) && /^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(payout.ifsc.trim());
        const hasUpi = /^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(payout.upiId.trim());
        if (!hasBank && !hasUpi) {
            showToast('Enter bank details (name, account number, IFSC) or a UPI ID', 'error');
            return;
        }
        setIsSubmittingWd(true);
        try {
            await customerApi.requestWithdrawal({ amount: amt, transferType: wdType, payoutDetails: payout });
            showToast('Withdrawal request submitted', 'success');
            setIsWithdrawOpen(false);
            setWdAmount('');
            setReloadKey((k) => k + 1);
        } catch (err) {
            showToast(err?.response?.data?.message || 'Failed to submit withdrawal request', 'error');
        } finally {
            setIsSubmittingWd(false);
        }
    };

    useEffect(() => {
        const fetchData = async () => {
            setLoading(true);
            try {
                const customerToken = getStoredAuthToken(STORAGE_KEYS.AUTH_CUSTOMER);
                // Each source is fetched independently so a failure in one (e.g. the main
                // orders/profile call) never wipes out data the others already fetched
                // successfully, such as the laundry wallet balance.
                const [profileRes, ordersRes, txRes, laundryWalletRes, laundryOrdersRes] = await Promise.all([
                    customerApi.getProfile().catch(() => null),
                    customerApi.getMyOrders({ limit: 100 }).catch(() => null),
                    customerApi.getWalletTransactions({ limit: 100 }).catch(() => null),
                    customerToken ? laundryApi('/wallet', { token: customerToken }).catch(() => null) : Promise.resolve(null),
                    customerToken ? laundryApi('/orders', { token: customerToken }).catch(() => null) : Promise.resolve(null),
                ]);
                const profile = profileRes?.data?.result ?? profileRes?.data?.data ?? profileRes?.data;
                const rawOrders = ordersRes?.data?.results ?? ordersRes?.data?.result ?? [];
                const rawOrderList = Array.isArray(rawOrders) ? rawOrders : (rawOrders?.items ?? []);
                const orders = Array.isArray(rawOrderList) ? rawOrderList : [];
                const walletTxsRaw = txRes?.data?.result?.items ?? txRes?.data?.results ?? [];
                const walletTxs = Array.isArray(walletTxsRaw) ? walletTxsRaw : [];
                const laundryWallet = laundryWalletRes?.wallet ?? null;
                const laundryOrders = Array.isArray(laundryOrdersRes?.orders) ? laundryOrdersRes.orders : [];

                const mainBal = Number(profile?.walletBalance ?? 0);
                const laundryBal = Number(laundryWallet?.balance ?? 0);
                const combinedBal = Math.round((mainBal + laundryBal) * 100) / 100;

                setBalanceBreakdown({ main: mainBal, laundry: laundryBal });
                setBalance(combinedBal);
                setProfileInfo(profile || null);
                if (profile?.mlmInfo) {
                    setMlmInfo(profile.mlmInfo);
                }
                setTransactions(
                    buildUnifiedTransactions({
                        orders,
                        walletTxs,
                        laundryWallet,
                        laundryOrders,
                    }),
                );
            } catch (err) {
                console.error('Wallet fetch error:', err);
                setBalanceBreakdown({ main: 0, laundry: 0 });
                setBalance(0);
                setTransactions([]);
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, [reloadKey]);

    const visibleTransactions = transactions.filter(
        (tx) => channelFilter === 'all' || tx.channel === channelFilter,
    );

    return (
        <div
            className={
                embedded
                    ? "shared-wallet-page flex-1 min-h-0 overflow-y-auto bg-white pb-6 font-['Outfit',_sans-serif]"
                    : "shared-wallet-page min-h-screen bg-white pb-16 font-['Outfit',_sans-serif]"
            }
        >
            <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md px-4 pt-4 pb-2 border-b border-slate-100 mb-2 flex items-center gap-2">
                <button
                    onClick={() => (onBack ? onBack() : navigate(-1))}
                    className="w-10 h-10 flex items-center justify-center hover:bg-slate-100 rounded-full transition-colors -ml-1"
                >
                    <ChevronLeft size={22} className="text-slate-800" />
                </button>
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">Wallet</h1>
            </div>

            <div className="max-w-2xl mx-auto px-4 pt-1 relative z-20 space-y-4">
                <div className="bg-white rounded-3xl border border-slate-100 p-5 sm:p-6 shadow-xs flex items-center justify-between gap-2 overflow-hidden relative">
                    {/* Left Column */}
                    <div className="flex flex-col items-start text-left min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-800 tracking-tight">My Wallet</p>
                        <h2 className="text-3xl sm:text-4xl font-black text-slate-900 mt-1.5 leading-none tracking-tight">
                            {loading ? '...' : `₹${(balance || 0).toFixed(2)}`}
                        </h2>
                        <p className="text-xs font-bold text-slate-400 mt-1.5 leading-none">Available Payable Balance</p>
                        {!loading && (
                            <div className="flex flex-wrap gap-1.5 mt-2.5">
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold text-slate-700">
                                    Quick &amp; Ecom: ₹{balanceBreakdown.main.toFixed(2)}
                                </span>
                                <span className="px-2 py-0.5 rounded-full bg-sky-50 text-[10px] font-bold text-sky-700 border border-sky-100">
                                    Laundry: ₹{balanceBreakdown.laundry.toFixed(2)}
                                </span>
                            </div>
                        )}
                        
                        <button 
                            onClick={() => showToast("Add Money feature coming soon!", "info")}
                            className="mt-5 h-9 px-5 rounded-full bg-gradient-to-r from-[#2e7d32] to-[#1b5e20] hover:from-[#2e7d32]/95 hover:to-[#1b5e20]/95 text-white font-black text-[11px] flex items-center gap-1.5 shadow-2xs hover:scale-105 active:scale-95 transition-all select-none"
                        >
                            <span>Add Money</span>
                            <ArrowRight size={13} strokeWidth={3} />
                        </button>
                        <button
                            onClick={() => setIsWithdrawOpen(true)}
                            className="mt-2 h-9 px-5 rounded-full border-2 border-[#2e7d32] bg-white text-[#2e7d32] font-black text-[11px] flex items-center gap-1.5 hover:bg-emerald-50 active:scale-95 transition-all select-none"
                        >
                            <span>Withdraw</span>
                            <ArrowUpRight size={13} strokeWidth={3} />
                        </button>
                        <button
                            onClick={() => setIsTransferOpen(true)}
                            className="mt-2 h-9 px-5 rounded-full border-2 border-amber-500 bg-white text-amber-700 font-black text-[11px] flex items-center gap-1.5 hover:bg-amber-50 active:scale-95 transition-all select-none"
                        >
                            <span>Transfer</span>
                            <ArrowDownLeft size={13} strokeWidth={3} className="rotate-180" />
                        </button>
                    </div>

                    {/* Right Column */}
                    <div className="w-[128px] sm:w-[160px] h-[110px] sm:h-[130px] flex items-center justify-center shrink-0">
                        <img 
                            src="/wallet iamge .png" 
                            alt="Wallet Illustration" 
                            className="w-full h-full object-contain"
                        />
                    </div>
                </div>

                {/* Weekly Subscription */}
                {effectiveSubFee > 0 && (
                    <div className="bg-gradient-to-r from-orange-50/80 via-white to-amber-50/80 rounded-3xl p-4 border border-orange-200/70 shadow-xs space-y-2.5">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <ShieldCheck className="h-5 w-5 text-orange-500" />
                                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">{laundryMode ? 'Laundry Weekly Subscription' : 'Weekly Subscription'}</span>
                            </div>
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${effectiveIsSubActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                {effectiveIsSubActive ? 'Active' : effectiveWeeklySub.expiresAt ? 'Expired' : 'Not Active'}
                            </span>
                        </div>
                        <div className="flex items-center justify-between text-xs text-slate-600">
                            <span>Amount: <b>₹{effectiveSubFee} / week</b></span>
                            {effectiveWeeklySub.expiresAt && (
                                <span>Valid until: <b>{new Date(effectiveWeeklySub.expiresAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b></span>
                            )}
                        </div>
                        {!effectiveIsSubActive && (
                            <div className="grid grid-cols-2 gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={handlePaySubFromWallet}
                                    disabled={isPayingSub || loading}
                                    className="py-2.5 rounded-xl border-2 border-orange-500 bg-white text-orange-600 text-[11px] font-black uppercase tracking-wider disabled:opacity-60"
                                >
                                    {isPayingSub ? 'Please wait...' : `Pay from Wallet • ₹${effectiveSubFee}`}
                                </button>
                                <button
                                    type="button"
                                    onClick={handlePaySubOnline}
                                    disabled={isPayingSub || loading}
                                    className="py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-black uppercase tracking-wider disabled:opacity-60"
                                >
                                    {isPayingSub ? 'Please wait...' : `Pay Online • ₹${effectiveSubFee}`}
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* MLM Earnings Breakdown Card */}
                <div className="bg-gradient-to-br from-amber-50 to-orange-50/60 rounded-3xl border border-amber-100 p-5 shadow-xs">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <span className="text-lg">🌿</span>
                            <h3 className="font-bold text-slate-800 text-sm">MLM Income & Tree Status</h3>
                        </div>
                        <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider ${mlmInfo.hasTreeId ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}`}>
                            {mlmInfo.hasTreeId ? 'Active Member' : 'Pending Placement'}
                        </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-2">
                        <div className="bg-white/80 backdrop-blur-sm rounded-2xl p-3 border border-amber-100/80">
                            <p className="text-[10px] font-bold text-slate-500 uppercase">MLM Total Earnings</p>
                            <p className="text-lg font-black text-slate-900 mt-0.5">₹{(mlmInfo.totalEarning || 0).toFixed(2)}</p>
                            <p className="text-[9px] text-slate-400 font-medium">From binary pairs & tree</p>
                        </div>
                        <div className="bg-white/80 backdrop-blur-sm rounded-2xl p-3 border border-amber-100/80">
                            <p className="text-[10px] font-bold text-slate-500 uppercase">Weekly Income</p>
                            <p className="text-lg font-black text-amber-700 mt-0.5">₹{(mlmInfo.weeklyAccumulatedIncome || 0).toFixed(2)}</p>
                            <p className="text-[9px] text-slate-400 font-medium">Accumulated this week</p>
                        </div>
                    </div>
                </div>

                {/* Wallet to Wallet transfers */}
                {transferInfo?.items?.length > 0 && (
                    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100">
                            <h3 className="text-base font-bold text-slate-800">Wallet Transfers</h3>
                        </div>
                        <div className="divide-y divide-slate-100">
                            {transferInfo.items.map((t) => (
                                <div key={t.id} className="px-4 py-3 flex items-center justify-between">
                                    <div>
                                        <p className="text-sm font-bold text-slate-800">{t.direction === 'in' ? 'Received from' : 'Sent to'} {t.otherName}</p>
                                        <p className="text-[11px] font-medium text-slate-500">{t.otherPhone} • {formatDate(t.createdAt)}</p>
                                    </div>
                                    <div className={`text-sm font-bold ${t.direction === 'in' ? 'text-teal-600' : 'text-slate-900'}`}>
                                        {t.direction === 'in' ? '+' : '-'}₹{Number(t.amount || 0).toLocaleString('en-IN')}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Withdrawal requests */}
                {withdrawals.length > 0 && (
                    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100">
                            <h3 className="text-base font-bold text-slate-800">Withdrawal Requests</h3>
                        </div>
                        <div className="divide-y divide-slate-100">
                            {withdrawals.map((w) => (
                                <div key={w._id} className="px-4 py-3 flex items-center justify-between">
                                    <div>
                                        <p className="text-sm font-bold text-slate-800">₹{Math.abs(Number(w.amount || 0)).toLocaleString('en-IN')} • {TRANSFER_LABELS[w.meta?.transferType] || 'Bank Transfer'}</p>
                                        <p className="text-[11px] font-medium text-slate-500">{formatDate(w.createdAt)}</p>
                                        {w.meta?.withdrawalCharges && (
                                            <p className="text-[10px] text-slate-400">You get ₹{Number(w.meta.withdrawalCharges.netPayable || 0).toLocaleString('en-IN')} after charges</p>
                                        )}
                                    </div>
                                    <span className={`text-[10px] font-black uppercase px-2 py-1 rounded-lg ${w.status === 'Settled' ? 'bg-emerald-50 text-emerald-700' : w.status === 'Failed' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'}`}>
                                        {w.status === 'Failed' ? 'Rejected (refunded)' : w.status === 'Settled' ? 'Paid' : w.status}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-800">Transaction History</h3>
                            <div className="w-10 h-10 rounded-full bg-teal-50/80 border border-teal-100 flex items-center justify-center text-teal-700 shrink-0">
                                <span className="text-lg">👛</span>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                            {CHANNEL_FILTERS.map((f) => (
                                <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setChannelFilter(f.id)}
                                    className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors shrink-0 ${
                                        channelFilter === f.id
                                            ? 'bg-slate-900 text-white border-slate-900'
                                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                    }`}
                                >
                                    {f.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {loading ? (
                        <div className="py-6 flex justify-center text-slate-400 text-sm font-semibold">
                            Loading...
                        </div>
                    ) : visibleTransactions.length === 0 ? (
                        <div className="py-6 flex flex-col items-center justify-center text-center px-6">
                            <p className="text-sm font-semibold text-slate-500 mb-1">No wallet transactions yet</p>
                            <p className="text-xs text-slate-400">
                                Quick Commerce, E-commerce, and Laundry wallet activity will appear here.
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100">
                            {visibleTransactions.map((tx) => {
                                const badge = CHANNEL_BADGE[tx.channel] ?? CHANNEL_BADGE.wallet;
                                return (
                                    <div key={tx._id} className="px-4 py-3.5 flex items-center justify-between hover:bg-slate-50/80 transition-colors">
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className={`w-11 h-11 rounded-full border flex items-center justify-center shadow-2xs shrink-0 ${tx.type === 'credit' ? 'bg-teal-50/80 border-teal-100 text-teal-700' : 'bg-slate-50 border-slate-100 text-slate-700'}`}>
                                                <span className="text-lg">{tx.type === 'credit' ? '💰' : '🛍️'}</span>
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <h4 className="font-bold text-slate-800 text-sm">{tx.title}</h4>
                                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${badge.cls}`}>
                                                        {badge.label}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] font-medium text-slate-500">{formatDate(tx.date)}</p>
                                                {tx.orderId && (
                                                    <p className="text-[10px] text-slate-400 truncate">#{tx.orderId}</p>
                                                )}
                                            </div>
                                        </div>
                                        <div className={`text-sm font-bold shrink-0 ml-2 ${tx.type === 'credit' ? 'text-teal-600' : 'text-slate-900'}`}>
                                            {tx.type === 'credit' ? '+' : '-'}₹{(tx.amount || 0).toLocaleString('en-IN')}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* Wallet to Wallet transfer modal */}
            {isTransferOpen && (
                <div className="fixed inset-0 z-[1000] bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !trBusy && setIsTransferOpen(false)}>
                    <form
                        onSubmit={submitTransfer}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90dvh] overflow-y-auto"
                        style={{ paddingBottom: 'calc(1.25rem + var(--app-safe-bottom, 0px))' }}
                    >
                        <h3 className="text-lg font-black text-slate-900">Wallet to Wallet Transfer</h3>
                        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-100">
                            <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">MLM income available to transfer</p>
                            <p className="text-2xl font-black text-slate-900 mt-0.5">₹{Number(transferInfo?.transferable || 0)}</p>
                            <p className="text-[10px] text-slate-500 mt-1">No charges on transfer. Charges apply only on withdrawal (Bank / Quick Transfer).</p>
                        </div>
                        <div className="flex gap-2">
                            <input
                                type="tel"
                                inputMode="numeric"
                                maxLength={10}
                                value={trPhone}
                                onChange={(e) => { setTrPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); setTrRecipient(null); }}
                                placeholder="Receiver's mobile number"
                                className="flex-1 min-w-0 px-4 py-3 rounded-2xl ring-1 ring-slate-200 text-sm font-semibold outline-none"
                            />
                            <button type="button" onClick={findRecipient} disabled={trBusy} className="px-4 rounded-2xl bg-slate-900 text-white text-xs font-black uppercase disabled:opacity-60">Find</button>
                        </div>
                        {trRecipient && (
                            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-100 text-sm font-bold text-emerald-800">
                                Sending to: {trRecipient.name} ({trRecipient.phone})
                            </div>
                        )}
                        <input
                            type="number"
                            inputMode="decimal"
                            value={trAmount}
                            onChange={(e) => setTrAmount(e.target.value)}
                            placeholder="Amount"
                            className="w-full px-4 py-3 rounded-2xl ring-1 ring-slate-200 text-lg font-black outline-none"
                        />
                        <div className="flex gap-2 pt-1">
                            <button type="button" onClick={() => setIsTransferOpen(false)} disabled={trBusy} className="flex-1 py-3 rounded-2xl bg-slate-100 text-slate-700 text-xs font-black uppercase">Cancel</button>
                            <button type="submit" disabled={trBusy || !trRecipient} className="flex-1 py-3 rounded-2xl bg-amber-500 text-white text-xs font-black uppercase disabled:opacity-60">{trBusy ? 'Please wait...' : 'Send Money'}</button>
                        </div>
                    </form>
                </div>
            )}

            {/* Withdraw modal */}
            {isWithdrawOpen && (
                <div className="fixed inset-0 z-[1000] bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !isSubmittingWd && setIsWithdrawOpen(false)}>
                    <form
                        onSubmit={submitWithdrawal}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90dvh] overflow-y-auto"
                        style={{ paddingBottom: 'calc(1.25rem + var(--app-safe-bottom, 0px))' }}
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-lg font-black text-slate-900">Withdraw Money</h3>
                            <p className="text-xs font-bold text-slate-500">Withdrawable ₹{Number(balanceBreakdown.main || 0).toFixed(2)}</p>
                        </div>
                        <input
                            type="number"
                            inputMode="decimal"
                            value={wdAmount}
                            onChange={(e) => setWdAmount(e.target.value)}
                            placeholder="Enter amount"
                            className="w-full px-4 py-3 rounded-2xl ring-1 ring-slate-200 focus:ring-2 focus:ring-emerald-500/30 text-lg font-black outline-none"
                        />
                        <div className="grid grid-cols-2 gap-2">
                            {[
                                { id: 'bank_transfer', label: 'Bank Transfer' },
                                { id: 'quick_transfer', label: `Quick Transfer (+${Number(settings?.withdrawalQuickTransferPercent ?? 2)}%)` },
                            ].map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setWdType(opt.id)}
                                    className={`px-2 py-2.5 rounded-xl border-2 text-[11px] font-bold leading-tight transition-all ${wdType === opt.id ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-white text-slate-600'}`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                        {Number(wdAmount) > 0 && (() => {
                            const a = Number(wdAmount);
                            const tdsP = Number(settings?.withdrawalTdsPercent ?? 5);
                            const svcP = Number(settings?.withdrawalServiceChargePercent ?? 5);
                            const admP = Number(settings?.withdrawalAdminChargePercent ?? 15);
                            const qtP = wdType === 'quick_transfer' ? Number(settings?.withdrawalQuickTransferPercent ?? 2) : 0;
                            const r2 = (n) => Math.round(n * 100) / 100;
                            const tds = r2((a * tdsP) / 100), svc = r2((a * svcP) / 100), adm = r2((a * admP) / 100), qt = r2((a * qtP) / 100);
                            const net = r2(Math.max(0, a - tds - svc - adm - qt));
                            const f = (n) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
                            return (
                                <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100 space-y-1.5">
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>TDS ({tdsP}%)</span><span>- {f(tds)}</span></div>
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Service Charge ({svcP}%)</span><span>- {f(svc)}</span></div>
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Admin Charge ({admP}%)</span><span>- {f(adm)}</span></div>
                                    {qt > 0 && (<div className="flex justify-between text-xs font-semibold text-slate-600"><span>Quick Transfer ({qtP}%)</span><span>- {f(qt)}</span></div>)}
                                    <div className="flex justify-between text-sm font-black text-emerald-700 pt-1.5 border-t border-slate-200"><span>You will receive</span><span>{f(net)}</span></div>
                                </div>
                            );
                        })()}
                        <div className="space-y-2">
                            <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">Send money to (bank or UPI)</p>
                            <input value={payout.accountHolderName} onChange={(e) => setPayout({ ...payout, accountHolderName: e.target.value })} placeholder="Account holder name" className="w-full px-4 py-2.5 rounded-xl ring-1 ring-slate-200 text-sm outline-none" />
                            <div className="grid grid-cols-2 gap-2">
                                <input value={payout.accountNumber} inputMode="numeric" onChange={(e) => setPayout({ ...payout, accountNumber: e.target.value.replace(/\D/g, '').slice(0, 18) })} placeholder="Account number" className="w-full px-4 py-2.5 rounded-xl ring-1 ring-slate-200 text-sm outline-none" />
                                <input value={payout.ifsc} onChange={(e) => setPayout({ ...payout, ifsc: e.target.value.toUpperCase().slice(0, 11) })} placeholder="IFSC" className="w-full px-4 py-2.5 rounded-xl ring-1 ring-slate-200 text-sm outline-none" />
                            </div>
                            <p className="text-center text-[10px] font-bold text-slate-400">— OR —</p>
                            <input value={payout.upiId} onChange={(e) => setPayout({ ...payout, upiId: e.target.value.trim() })} placeholder="UPI ID (e.g. name@okaxis)" className="w-full px-4 py-2.5 rounded-xl ring-1 ring-slate-200 text-sm outline-none" />
                        </div>
                        <div className="flex gap-2 pt-1">
                            <button type="button" onClick={() => setIsWithdrawOpen(false)} disabled={isSubmittingWd} className="flex-1 py-3 rounded-2xl bg-slate-100 text-slate-700 text-xs font-black uppercase">Cancel</button>
                            <button type="submit" disabled={isSubmittingWd} className="flex-1 py-3 rounded-2xl bg-[#2e7d32] text-white text-xs font-black uppercase disabled:opacity-60">{isSubmittingWd ? 'Please wait...' : 'Submit Request'}</button>
                        </div>
                        <p className="text-[10px] text-slate-400 text-center">The amount is held from your wallet. If admin rejects the request, it comes back to your wallet.</p>
                    </form>
                </div>
            )}
        </div>
    );
};

export default WalletPage;
