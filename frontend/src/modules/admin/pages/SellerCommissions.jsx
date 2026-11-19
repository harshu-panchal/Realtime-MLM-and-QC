import React, { useEffect, useState } from "react";
import axiosInstance from "@core/api/axios";
import { useToast } from "@shared/components/ui/Toast";
import { BadgePercent, RefreshCw } from "lucide-react";

const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const todayStr = () => new Date().toISOString().slice(0, 10);
const monthStartStr = () => { const d = new Date(); d.setDate(1); return d.toISOString().slice(0, 10); };
const errMsg = (e, d) => e?.response?.data?.message || (e?.response?.status ? `${d} (error ${e.response.status})` : d);
const fmtDate = (d) => (d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
const rateLabel = (t, v) => (v === null || v === undefined ? "-" : t === "fixed" ? `₹${v} fixed` : `${v}%`);
const card = "bg-white rounded-2xl border border-slate-100 shadow-sm p-4";
const input = "h-10 px-3 rounded-xl border border-slate-200 text-sm font-semibold outline-none focus:border-slate-900 bg-white";

/** Admin: commission received from sellers (per seller + per order). Read-only, from DB. */
const SellerCommissions = () => {
  const { showToast } = useToast();
  const [from, setFrom] = useState(monthStartStr());
  const [to, setTo] = useState(todayStr());
  const [sellerId, setSellerId] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = async (p = page) => {
    setLoading(true);
    try {
      const res = await axiosInstance.get("/admin/seller-commissions", {
        params: {
          from: new Date(`${from}T00:00:00`).toISOString(),
          to: new Date(`${to}T23:59:59.999`).toISOString(),
          sellerId: sellerId || undefined,
          page: p,
          limit: 25,
        },
      });
      setData(res.data.result || null);
    } catch (err) {
      showToast(errMsg(err, "Failed to load seller commissions"), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { setPage(1); load(1); }, [from, to, sellerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / (data?.limit || 25)));
  const sellers = data?.sellers || [];
  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="p-2 rounded-xl bg-emerald-100 text-emerald-600"><BadgePercent size={22} /></span>
          <div>
            <h1 className="text-2xl font-black text-slate-900">Seller Commission</h1>
            <p className="text-sm text-slate-500">Commission paid by sellers to admin on every delivered order (cash / online / wallet).</p>
          </div>
        </div>
        <button onClick={() => load(page)} className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-2">
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <div className={`${card} flex flex-wrap items-end gap-3`}>
        <label className="text-xs font-bold text-slate-500 flex flex-col gap-1">From<input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={input} /></label>
        <label className="text-xs font-bold text-slate-500 flex flex-col gap-1">To<input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={input} /></label>
        {sellerId && (
          <button onClick={() => setSellerId("")} className="h-10 px-4 rounded-xl bg-slate-100 text-xs font-bold text-slate-700">
            Clear seller filter
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={card}><p className="text-[11px] font-black uppercase tracking-wider text-slate-400">Total Commission Received</p><p className="text-2xl font-black text-emerald-600 mt-1">{inr(data?.totalCommission)}</p></div>
        <div className={card}><p className="text-[11px] font-black uppercase tracking-wider text-slate-400">Today</p><p className="text-2xl font-black text-slate-900 mt-1">{inr(data?.todayCommission)}</p></div>
        <div className={card}><p className="text-[11px] font-black uppercase tracking-wider text-slate-400">Orders</p><p className="text-2xl font-black text-slate-900 mt-1">{data?.commissionCount || 0}</p></div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
        <div className="p-4 border-b border-slate-100"><h2 className="text-sm font-black text-slate-900">Seller-wise Commission</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                <th className="px-5 py-3">Seller</th>
                <th className="px-5 py-3">Orders</th>
                <th className="px-5 py-3">Commission Paid</th>
                <th className="px-5 py-3">Wallet Balance</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody>
              {sellers.map((s) => (
                <tr key={s.sellerId} className="border-b border-slate-50">
                  <td className="px-5 py-3"><p className="font-bold text-slate-900">{s.shopName}</p><p className="text-xs text-slate-500">{s.ownerName}{s.phone ? ` • ${s.phone}` : ""}</p></td>
                  <td className="px-5 py-3 font-semibold text-slate-700">{s.orders}</td>
                  <td className="px-5 py-3 font-black text-emerald-600">{inr(s.totalCommission)}</td>
                  <td className={`px-5 py-3 font-bold ${s.walletBalance > 0 ? "text-slate-900" : "text-rose-600"}`}>{inr(s.walletBalance)}</td>
                  <td className="px-5 py-3">
                    <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-lg ${s.walletSuspended ? "bg-rose-100 text-rose-700" : s.applicationStatus === "approved" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                      {s.walletSuspended ? "Suspended (wallet)" : s.applicationStatus || "-"}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button onClick={() => setSellerId(s.sellerId)} className="text-xs font-bold text-brand-600 hover:underline">View orders</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && sellers.length === 0 && <p className="py-10 text-center text-sm font-bold text-slate-400">No commission in this period.</p>}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm">
        <div className="p-4 border-b border-slate-100"><h2 className="text-sm font-black text-slate-900">Order-wise Commission</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[820px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Order</th>
                <th className="px-5 py-3">Seller</th>
                <th className="px-5 py-3">Payment</th>
                <th className="px-5 py-3">Sale Amount</th>
                <th className="px-5 py-3">Rate</th>
                <th className="px-5 py-3 text-right">Commission</th>
              </tr>
            </thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id} className="border-b border-slate-50">
                  <td className="px-5 py-3 text-xs text-slate-600">{fmtDate(t.createdAt)}</td>
                  <td className="px-5 py-3 font-bold text-slate-900">#{t.orderId || "-"}</td>
                  <td className="px-5 py-3 text-slate-700">{t.shopName}</td>
                  <td className="px-5 py-3"><span className="text-[10px] font-black px-2 py-1 rounded-lg bg-slate-100 text-slate-600">{t.paymentMode || "-"}</span></td>
                  <td className="px-5 py-3 text-slate-700">{t.saleAmount !== null ? inr(t.saleAmount) : "-"}</td>
                  <td className="px-5 py-3 text-slate-700">{rateLabel(t.commissionType, t.commissionValue)}</td>
                  <td className="px-5 py-3 text-right font-black text-emerald-600">{inr(t.commission)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && items.length === 0 && <p className="py-10 text-center text-sm font-bold text-slate-400">No orders.</p>}
        </div>
        {totalPages > 1 && (
          <div className="p-4 flex items-center justify-end gap-2 border-t border-slate-100">
            <button disabled={page <= 1} onClick={() => { setPage(page - 1); load(page - 1); }} className="px-3 py-2 rounded-lg bg-slate-100 text-xs font-bold disabled:opacity-40">Prev</button>
            <span className="text-xs font-bold text-slate-600">Page {page} / {totalPages}</span>
            <button disabled={page >= totalPages} onClick={() => { setPage(page + 1); load(page + 1); }} className="px-3 py-2 rounded-lg bg-slate-100 text-xs font-bold disabled:opacity-40">Next</button>
          </div>
        )}
      </div>
    </div>
  );
};

export default SellerCommissions;
