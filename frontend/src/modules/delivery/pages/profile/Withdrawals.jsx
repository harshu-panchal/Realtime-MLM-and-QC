import React, { useState, useEffect } from "react";
import {
    IndianRupee,
    Clock,
    CheckCircle2,
    XCircle,
    ArrowLeft,
    ArrowUpRight,
    Wallet,
    AlertCircle,
    RotateCw,
    ChevronLeft,
    ArrowRight,
    X
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import Button from "@/shared/components/ui/Button";
import { deliveryApi, RIDER_SIGNUP_MIN_DEPOSIT } from "../../services/deliveryApi";
import { useSettings } from "@core/context/SettingsContext";
import { useAuth } from "@core/context/AuthContext";
import WalletDepositSection from "@shared/components/wallet/WalletDepositSection";

// Add money by bank transfer (receipt + UTR, credited after admin verification)
const depositApi = {
    list: deliveryApi.getWalletDeposits,
    submit: deliveryApi.submitWalletDeposit,
    receipt: deliveryApi.getWalletDepositReceipt,
};

const Withdrawals = () => {
    const navigate = useNavigate();
    const [amount, setAmount] = useState("");
    const { settings } = useSettings();
    const { user, refreshUser } = useAuth();
    // New rider: onboarding fee is deducted from this wallet, then the rider can go online.
    const onboardingFeeDue = user?.onboardingPayment?.status === "due";
    const [transferType, setTransferType] = useState('bank_transfer');
    const [loading, setLoading] = useState(false);
    const [fetching, setFetching] = useState(true);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [stats, setStats] = useState({
        availableBalance: 0,
        pendingWithdrawals: 0,
        history: []
    });

    const fetchData = async () => {
        try {
            setFetching(true);
            const res = await deliveryApi.getEarnings();
            if (res.data.success) {
                setStats({
                    // Real withdrawable wallet balance (same as the server check); older servers send only totalEarnings.
                    availableBalance: Number(res.data.result.walletBalance ?? res.data.result.totalEarnings ?? 0),
                    pendingWithdrawals: (res.data.result.recentTransactions || [])
                        .filter(t => t.type.includes('Withdrawal') && (t.status === 'Pending' || t.status === 'Processing'))
                        .reduce((acc, t) => acc + Math.abs(t.amount), 0),
                    history: (res.data.result.recentTransactions || [])
                        .filter(t => t.type.includes('Withdrawal'))
                });
            }
        } catch (error) {
            console.error("Fetch Error:", error);
            // Fallback with mock data for frontend demo if API fails
            setStats({
                availableBalance: 1250,
                pendingWithdrawals: 0,
                history: [
                    { id: 'WDR123', amount: 500, status: 'Settled', date: '2024-03-20', type: 'Withdrawal' },
                    { id: 'WDR124', amount: 300, status: 'Pending', date: '2024-03-21', type: 'Withdrawal' }
                ]
            });
        } finally {
            setFetching(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const handleRequest = async () => {
        if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
            return toast.error("Please enter a valid amount");
        }
        if (Number(amount) > stats.availableBalance) {
            return toast.error("Insufficient balance");
        }

        setLoading(true);
        try {
            const res = await deliveryApi.requestWithdrawal({ amount: Number(amount) , transferType });
            if (res.data.success) {
                toast.success("Withdrawal request submitted successfully!");
                setAmount("");
                fetchData();
            } else {
                toast.error(res.data.message || "Failed to submit request");
            }
        } catch (error) {
            toast.error(error.response?.data?.message || "Failed to submit request");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-white pb-16 font-['Outfit',_sans-serif]">
            {/* Top Header */}
            <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-md px-4 pt-4 pb-2 border-b border-slate-100 mb-2 flex items-center gap-2">
                <button
                    onClick={() => navigate(-1)}
                    className="w-10 h-10 flex items-center justify-center hover:bg-slate-100 rounded-full transition-colors -ml-1"
                >
                    <ChevronLeft size={22} className="text-slate-800" />
                </button>
                <h1 className="text-xl font-bold text-slate-900 tracking-tight">Withdrawals</h1>
            </div>

            <div className="max-w-2xl mx-auto px-4 pt-1 relative z-20 space-y-4">
                {/* Balance Card */}
                <div className="bg-white rounded-3xl border border-slate-100 p-6 shadow-xs flex items-center justify-between overflow-hidden relative">
                    {/* Left Column */}
                    <div className="flex flex-col items-start text-left">
                        <p className="text-xs font-bold text-slate-800 tracking-tight">Available Balance</p>
                        <h2 className="text-3xl sm:text-4xl font-black text-slate-900 mt-1.5 leading-none tracking-tight">
                            ₹{stats.availableBalance.toLocaleString()}
                        </h2>
                        
                        <div className="flex items-center gap-1 mt-2 text-[11px] font-bold text-amber-600 bg-amber-50 px-2 py-1 rounded-md">
                            <Clock size={12} />
                            <span>Pending: ₹{stats.pendingWithdrawals.toLocaleString()}</span>
                        </div>
                        
                        <button 
                            onClick={() => setIsModalOpen(true)}
                            className="mt-4 h-9 px-4 rounded-full bg-gradient-to-r from-[#2e7d32] to-[#1b5e20] hover:from-[#2e7d32]/95 hover:to-[#1b5e20]/95 text-white font-black text-[11px] flex items-center gap-1.5 shadow-2xs hover:scale-105 active:scale-95 transition-all select-none"
                        >
                            <span>Withdraw Funds</span>
                            <ArrowRight size={13} strokeWidth={3} />
                        </button>
                    </div>

                    {/* Right Column */}
                    <div className="w-[140px] h-[120px] flex items-center justify-center shrink-0">
                        <img 
                            src="/wallet iamge .png" 
                            alt="Wallet Illustration" 
                            className="w-full h-full object-contain"
                        />
                    </div>
                </div>

                {onboardingFeeDue && (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
                        <p className="text-sm font-black text-amber-800">Onboarding fee due: ₹{user?.onboardingPayment?.amount || 0}</p>
                        <p className="text-xs font-medium text-amber-700 mt-0.5">Add money to your wallet below (bank transfer). After admin verifies it, the onboarding fee is deducted automatically and you can go online.</p>
                    </div>
                )}

                {/* Add money by bank transfer */}
                <WalletDepositSection api={depositApi} minDeposit={onboardingFeeDue ? Math.max(RIDER_SIGNUP_MIN_DEPOSIT, Number(user?.onboardingPayment?.amount || 0)) : 1} onCredited={() => { fetchData(); refreshUser?.(); }} />

                {/* History */}
                <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="text-base font-bold text-slate-800">Transfer History</h3>
                        <button
                            onClick={fetchData}
                            className="w-10 h-10 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-600 shrink-0 hover:bg-slate-100 transition-colors"
                        >
                            <RotateCw size={18} className={fetching ? "animate-spin" : ""} />
                        </button>
                    </div>

                    <div className="divide-y divide-slate-100">
                        {stats.history.length > 0 ? (
                            stats.history.map((item, idx) => (
                                <div key={item.id} className="px-4 py-3.5 flex items-center justify-between hover:bg-slate-50/80 transition-colors">
                                    <div className="flex items-center gap-3.5">
                                        <div className={`w-11 h-11 rounded-full border flex items-center justify-center shadow-2xs shrink-0 ${
                                            item.status === 'Settled' ? 'bg-teal-50/80 border-teal-100 text-teal-700' :
                                            item.status === 'Failed' ? 'bg-red-50 border-red-100 text-red-700' :
                                            'bg-amber-50 border-amber-100 text-amber-700'
                                        }`}>
                                            {item.status === 'Settled' ? <CheckCircle2 size={18} /> :
                                             item.status === 'Failed' ? <XCircle size={18} /> :
                                             <Clock size={18} />}
                                        </div>
                                        <div>
                                            <h4 className="font-bold text-slate-800 text-sm">₹{Math.abs(item.amount).toLocaleString()}</h4>
                                            <p className="text-[11px] font-medium text-slate-500">
                                                {new Date(item.date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })} • {item.id}
                                            </p>
                                        </div>
                                    </div>
                                    <div className={`text-[10px] font-bold px-2 py-1 rounded leading-none ${
                                        item.status === 'Settled' ? 'bg-brand-50 text-brand-600' : 
                                        item.status === 'Failed' ? 'bg-red-50 text-red-600' : 
                                        'bg-amber-50 text-amber-600'
                                    }`}>
                                        {item.status.toUpperCase()}
                                    </div>
                                </div>
                            ))
                        ) : (
                            <div className="py-8 flex flex-col items-center justify-center text-center px-6">
                                <Clock className="mx-auto text-slate-300 mb-2" size={32} />
                                <p className="text-sm font-semibold text-slate-500 mb-1">No history found</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Withdrawal Modal */}
            <AnimatePresence>
                {isModalOpen && (
                    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
                        <motion.div 
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsModalOpen(false)}
                            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
                        />
                        <motion.div 
                            initial={{ scale: 0.95, opacity: 0, y: 20 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.95, opacity: 0, y: 20 }}
                            className="bg-white rounded-3xl w-full max-w-sm relative z-10 overflow-hidden shadow-2xl border border-slate-100"
                        >
                            <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                                <h3 className="font-bold text-slate-800 flex items-center gap-2">
                                    <Wallet size={18} className="text-[#ff8200]" />
                                    Withdraw Funds
                                </h3>
                                <button onClick={() => setIsModalOpen(false)} className="p-1 rounded-full hover:bg-slate-200 text-slate-500 transition-colors">
                                    <X size={18} />
                                </button>
                            </div>
                            <div className="p-5 space-y-5">
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 block">
                                        Amount to Withdraw
                                    </label>
                                    <div className="relative">
                                        <IndianRupee className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={20} />
                                        <input
                                            type="number"
                                            placeholder="0.00"
                                            value={amount}
                                            onChange={(e) => setAmount(e.target.value)}
                                            className="w-full bg-slate-50 border border-slate-200 rounded-2xl py-3 pl-12 pr-4 font-bold text-xl outline-none focus:border-[#ff8200] focus:ring-2 focus:ring-[#ff8200]/20 transition-all"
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
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-2">
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>TDS ({tdsP}%)</span><span>- {f(tds)}</span></div>
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Service Charge ({svcP}%)</span><span>- {f(svc)}</span></div>
                                    <div className="flex justify-between text-xs font-semibold text-slate-600"><span>Admin Charge ({admP}%)</span><span>- {f(adm)}</span></div>
                                    {qt > 0 && (<div className="flex justify-between text-xs font-semibold text-slate-600"><span>Quick Transfer ({qtP}%)</span><span>- {f(qt)}</span></div>)}
                                    <div className="flex justify-between text-sm font-black text-emerald-700 pt-2 border-t border-slate-200"><span>You will receive</span><span>{f(net)}</span></div>
                                </div>
                            );
                        })()}

                                <div className="flex items-start gap-2 p-3 bg-amber-50 rounded-xl border border-amber-100/50">
                                    <AlertCircle className="text-amber-500 shrink-0 mt-0.5" size={16} />
                                    <p className="text-[10px] text-amber-700 font-medium leading-relaxed">
                                        Processing may take 24-48 business hours. Funds will be transferred to your primary bank account.
                                    </p>
                                </div>

                                <Button
                                    onClick={() => {
                                        handleRequest();
                                        if (amount && !isNaN(Number(amount)) && Number(amount) > 0 && Number(amount) <= stats.availableBalance) {
                                            setIsModalOpen(false);
                                        }
                                    }}
                                    disabled={loading || !amount || Number(amount) <= 0}
                                    className="w-full py-3.5 rounded-xl font-bold text-sm shadow-md bg-[#ff8200] hover:bg-[#e67600] text-white"
                                >
                                    {loading ? <RotateCw className="animate-spin mr-2" size={18} /> : null}
                                    {loading ? "PROCESSING..." : "SUBMIT REQUEST"}
                                </Button>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default Withdrawals;
