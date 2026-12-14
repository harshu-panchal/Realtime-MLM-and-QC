import React from "react";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Button from "@shared/components/ui/Button";
import {
  TrendingUp,
  BarChart3,
  DollarSign,
  Download,
  Banknote,
  ArrowDownToLine,
  Building2,
  Wallet,
  ArrowRight,
  Coins,
  Layers,
  Package,
} from "lucide-react";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

import { MagicCard } from "@/components/ui/magic-card";
import { BlurFade } from "@/components/ui/blur-fade";
import ShimmerButton from "@/components/ui/shimmer-button";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { exportToCSV } from "@/lib/exportUtils";
import { useSellerEarnings } from "../context/SellerEarningsContext";

const Earnings = () => {
  const navigate = useNavigate();
  const { earningsData: data, earningsLoading: loading, refreshEarnings } = useSellerEarnings();
  const [withdrawAmount, setWithdrawAmount] = React.useState("");
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = React.useState(false);
  const [isWithdrawing, setIsWithdrawing] = React.useState(false);

  React.useEffect(() => {
    if (data?.balances != null && withdrawAmount === "") {
      const settled = Number(data.balances?.settledBalance ?? 0);
      setWithdrawAmount(settled > 0 ? String(settled) : "");
    }
  }, [data?.balances]);

  const handleWithdraw = () => {
    const totalBalance = Number(data?.balances?.settledBalance ?? 0);
    const amount = parseFloat(withdrawAmount);
    if (isNaN(amount) || amount <= 0 || amount > totalBalance) {
      alert(
        "Please enter a valid amount between ₹0.01 and ₹" +
        totalBalance.toLocaleString(),
      );
      return;
    }

    setIsWithdrawing(true);
    setTimeout(() => {
      setIsWithdrawing(false);
      setIsWithdrawModalOpen(false);
      alert(
        `Withdrawal request of ₹${amount.toLocaleString()} submitted successfully!`,
      );
    }, 1500);
  };

  const exportReport = () => {
    alert("Exporting monthly earnings report as PDF (Simulation)");
  };

  if (loading) {
    return <div className="flex items-center justify-center h-screen font-black text-slate-600">LOADING EARNINGS...</div>;
  }
  return (
    <div className="space-y-3 sm:space-y-5 pb-16">
      <BlurFade delay={0.1}>
        <div className="space-y-3 sm:space-y-4">
          <div className="flex items-center gap-3">
            <span className="h-11 w-11 sm:h-12 sm:w-12 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
              <Coins className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-3xl font-black text-slate-900 leading-tight">Earnings</h1>
              <p className="text-xs sm:text-base text-slate-600 font-medium">
                Track your revenue, withdrawals, and transactions.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 sm:flex sm:justify-end">
            <button
              type="button"
              onClick={() => {
                const ledger = Array.isArray(data?.ledger) ? data.ledger : [];
                if (ledger.length === 0) {
                  toast.info("No transactions to export.");
                  return;
                }
                const exportData = ledger.map((txn) => ({
                  id: txn.id ?? txn.ref ?? "",
                  type: txn.type ?? "",
                  amount: `₹${Number(txn.amount ?? 0).toLocaleString()}`,
                  status: txn.status ?? "",
                  date: txn.date ?? (txn.createdAt ? new Date(txn.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ""),
                  customer: txn.customer ?? "",
                  ref: txn.ref ?? "",
                }));
                exportToCSV(exportData, "Seller_Earnings_Report", {
                  id: "Transaction ID",
                  type: "Type",
                  amount: "Amount",
                  status: "Status",
                  date: "Date",
                  customer: "Customer",
                  ref: "Reference",
                });
                toast.success("Earnings report downloaded successfully!");
              }}
              className="flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs sm:text-sm font-bold whitespace-nowrap hover:bg-slate-50 transition-colors">
              <Download className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
              Download Report
            </button>
            <button
              type="button"
              onClick={() => navigate("/seller/withdrawals")}
              className="flex items-center justify-center gap-1.5 sm:gap-2 px-2 sm:px-5 py-2.5 rounded-xl bg-primary text-white text-xs sm:text-sm font-bold whitespace-nowrap shadow-md shadow-primary/20 hover:opacity-95 transition-opacity">
              <Wallet className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
              Withdraw Funds
            </button>
          </div>
        </div>
      </BlurFade>

      <div className="grid grid-cols-2 gap-2 sm:gap-5">
        <BlurFade delay={0.2} className="h-full">
          <div className="relative h-full overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 text-white shadow-lg p-3 sm:p-5 flex flex-col justify-between">
            <div className="pointer-events-none absolute -bottom-10 -right-6 h-24 w-40 rounded-[50%] bg-white/10" />
            <div className="relative flex items-start gap-2 sm:gap-3">
              <span className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <BarChart3 className="h-5 w-5 sm:h-6 sm:w-6 text-white" />
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-base font-bold text-emerald-50 truncate">Total Revenue</p>
                <h3 className="text-lg sm:text-3xl font-black leading-tight truncate">₹{Number(data?.balances?.totalRevenue ?? 0).toLocaleString()}</h3>
              </div>
            </div>
            <p className="relative mt-2 sm:mt-4 text-[10px] sm:text-xs font-semibold text-emerald-50">
              Real-time earnings from orders.
            </p>
          </div>
        </BlurFade>

        <BlurFade delay={0.3} className="h-full">
          <div className="h-full rounded-2xl bg-white border border-slate-200 shadow-sm p-3 sm:p-5 flex flex-col justify-between">
            <div className="flex items-start gap-2 sm:gap-3">
              <span className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
                <Wallet className="h-5 w-5 sm:h-6 sm:w-6" />
              </span>
              <div className="min-w-0">
                <p className="text-xs sm:text-base font-bold text-slate-800 truncate">Total Withdrawn</p>
                <h3 className="text-lg sm:text-3xl font-black text-slate-900 leading-tight truncate">
                  ₹{Number(data?.balances?.totalWithdrawn ?? 0).toLocaleString()}
                </h3>
              </div>
            </div>
            <div className="mt-2 sm:mt-4 pt-2 sm:pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
              <p className="text-[10px] sm:text-xs font-semibold text-slate-600">Available to Withdraw</p>
              <p className="text-sm sm:text-lg font-black text-blue-600">
                ₹{Number(data?.balances?.settledBalance ?? 0).toLocaleString()}
              </p>
            </div>
          </div>
        </BlurFade>
      </div>

      <BlurFade delay={0.4}>
        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-3 sm:p-5">
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-lg font-black text-slate-900">Monthly Revenue Performance</h3>
              <p className="text-[11px] sm:text-sm text-slate-600 font-medium">Your revenue trend over the last 6 months.</p>
            </div>
          </div>
          <div className="h-[170px] sm:h-[260px] w-full mt-3 flex items-center justify-center">
            {(Array.isArray(data?.monthlyChart) ? data.monthlyChart : []).length === 0 ? (
              <p className="text-slate-600 text-sm font-medium">No monthly revenue data yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.monthlyChart} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#e2e8f0"
                  />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#475569", fontSize: 11, fontWeight: 600 }}
                    dy={6}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#475569", fontSize: 11, fontWeight: 600 }}
                    tickFormatter={(value) => `₹${value}`}
                    width={44}
                  />
                  <Tooltip
                    cursor={{ stroke: "#bfdbfe", strokeWidth: 1, strokeDasharray: "4 4" }}
                    contentStyle={{
                      borderRadius: "10px",
                      border: "1px solid #bfdbfe",
                      backgroundColor: "#eff6ff",
                      boxShadow: "0 6px 12px -4px rgb(0 0 0 / 0.1)",
                      fontSize: "12px",
                      fontWeight: "700",
                    }}
                    labelFormatter={(label) => `${label} Revenue`}
                    formatter={(value) => [`₹${value.toLocaleString()}`, "Revenue"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    fill="url(#colorRevenue)"
                    dot={{ r: 3.5, fill: "#ffffff", stroke: "#2563eb", strokeWidth: 2 }}
                    activeDot={{ r: 5.5, fill: "#2563eb", stroke: "#ffffff", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </BlurFade>

      <BlurFade delay={0.5}>
        <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-3 sm:p-5">
          <div className="flex justify-between items-center gap-2 mb-3">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <span className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
                <Layers className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm sm:text-lg font-black text-slate-900 truncate">Recent Per-Order Earnings</h3>
                <p className="text-[11px] sm:text-sm text-slate-600 font-medium truncate">Your latest order-wise earnings.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate("/seller/transactions")}
              className="flex items-center gap-1 text-xs sm:text-sm font-bold text-primary hover:underline shrink-0 whitespace-nowrap">
              View All
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          <div className="rounded-xl border border-slate-100 overflow-hidden">
            <table className="w-full table-fixed text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-[10px] sm:text-xs font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-2.5 pl-2 sm:pl-4 pr-1 w-[42%]">Order ID</th>
                  <th className="py-2.5 px-1 sm:px-4">Date / Status</th>
                  <th className="py-2.5 pr-2 sm:pr-4 pl-1 text-right w-[22%] sm:w-[18%]">Earning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(Array.isArray(data?.ledger) ? data.ledger : [])
                  .filter(txn => txn.type === "Order Payment" || (txn.amount > 0 && txn.type !== "Withdrawal"))
                  .slice(0, 5)
                  .map((txn, i) => (
                    <tr key={txn.id || i} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-2.5 pl-2 sm:pl-4 pr-1">
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <Package className="h-4 w-4 text-sky-600 shrink-0" />
                          <span className="text-[11px] sm:text-sm font-bold text-slate-900 truncate" title={String(txn.ref || txn.id || "N/A")}>
                            {txn.ref || txn.id || "N/A"}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-1 sm:px-4">
                        <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                          <span className="text-[11px] sm:text-sm font-medium text-slate-700 whitespace-nowrap">
                            {txn.date || (txn.createdAt ? new Date(txn.createdAt).toLocaleDateString() : "-")}
                          </span>
                          <Badge
                            variant="secondary"
                            className={cn(
                              "px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold tracking-wide uppercase",
                              txn.status === "Settled"
                                ? "bg-green-100 text-green-700"
                                : "bg-amber-100 text-amber-700"
                            )}
                          >
                            {txn.status || "Pending"}
                          </Badge>
                        </div>
                      </td>
                      <td className="py-2.5 pr-2 sm:pr-4 pl-1 text-xs sm:text-base font-black text-emerald-600 text-right whitespace-nowrap">
                        ₹{Number(txn.amount || 0).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                {(Array.isArray(data?.ledger) ? data.ledger : []).filter(txn => txn.type === "Order Payment" || (txn.amount > 0 && txn.type !== "Withdrawal")).length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-sm font-medium text-slate-500">
                      No order earnings found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </BlurFade>

      {/* Withdrawal Modal */}
      <AnimatePresence>
        {isWithdrawModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-md relative z-10 bg-white rounded-lg shadow-2xl overflow-hidden p-8 text-center">
              <div className="h-16 w-16 bg-brand-50 rounded-full flex items-center justify-center mx-auto mb-6 shadow-sm">
                <Banknote className="h-8 w-8 text-brand-600" />
              </div>

              <h2 className="text-2xl font-black text-slate-900 mb-2">
                Withdraw Funds
              </h2>
              <p className="text-sm text-slate-600 font-medium mb-8">
                Available Balance:{" "}
                <span className="text-brand-600 font-bold">
                  ₹{Number(data?.balances?.settledBalance ?? 0).toLocaleString()}
                </span>
              </p>

              <div className="space-y-4 text-left">
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5 block">
                    Amount
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-600 font-bold">
                      ₹
                    </span>
                    <input
                      type="number"
                      className="w-full pl-8 pr-4 py-3 rounded-lg border-slate-200 bg-slate-50 font-bold text-slate-900 focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all outline-none"
                      placeholder="0.00"
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5 block">
                    Select Bank Account
                  </label>
                  <div className="p-4 border border-slate-200 rounded-lg flex items-center gap-4 cursor-pointer hover:border-brand-500 hover:bg-brand-50/10 transition-all group">
                    <div className="h-10 w-10 bg-slate-100 rounded-lg flex items-center justify-center text-slate-600 group-hover:bg-brand-100 group-hover:text-brand-600 transition-colors">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-black text-slate-900">
                        HDFC Bank **** 4589
                      </p>
                      <p className="text-xs text-slate-600 font-bold">
                        Primary Account
                      </p>
                    </div>
                    <div className="h-5 w-5 rounded-full border-2 border-slate-200 group-hover:border-brand-500 group-hover:bg-brand-500 transition-all"></div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 mt-8">
                <button
                  onClick={() => setIsWithdrawModalOpen(false)}
                  className="py-3 rounded-lg font-black text-slate-600 hover:bg-slate-50 transition-colors">
                  CANCEL
                </button>
                <button
                  onClick={() => {
                    setIsWithdrawModalOpen(false);
                    alert("Withdrawal request submitted!");
                  }}
                  className="py-3 rounded-lg bg-black  text-primary-foreground font-black shadow-lg shadow-brand-200 hover:bg-brand-700 hover:shadow-brand-300 transition-all">
                  CONFIRM
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Earnings;
