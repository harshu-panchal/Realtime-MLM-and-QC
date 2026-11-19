import React, { useEffect, useState } from "react";
import axiosInstance from "@core/api/axios";
import { useToast } from "@shared/components/ui/Toast";
import { Truck, RefreshCw, Search } from "lucide-react";

const errMsg = (e, d) => e?.response?.data?.message || (e?.response?.status ? `${d} (error ${e.response.status})` : d);
const card = "bg-white rounded-2xl border border-slate-100 shadow-sm";
const input = "h-10 px-3 rounded-xl border border-slate-200 text-sm font-semibold outline-none focus:border-slate-900 bg-white";

/** Admin: delivery boys added by sellers (Free Delivery), with seller details. Read-only, from DB. */
const SellerDeliveryBoys = () => {
  const { showToast } = useToast();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sellerId, setSellerId] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = async (p = page) => {
    setLoading(true);
    try {
      const res = await axiosInstance.get("/admin/seller-delivery-boys", {
        params: { q: q || undefined, status: status || undefined, sellerId: sellerId || undefined, page: p, limit: 25 },
      });
      setData(res.data.result || null);
    } catch (err) {
      showToast(errMsg(err, "Failed to load seller delivery boys"), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => { setPage(1); load(1); }, 300);
    return () => clearTimeout(t);
  }, [q, status, sellerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = data?.items || [];
  const sellers = data?.sellers || [];
  const totalPages = Math.max(1, Math.ceil((data?.total || 0) / (data?.limit || 25)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="p-2 rounded-xl bg-emerald-100 text-emerald-600"><Truck size={22} /></span>
          <div>
            <h1 className="text-2xl font-black text-slate-900">Seller Delivery Boys</h1>
            <p className="text-sm text-slate-500">Delivery boys added by sellers for their own Free Delivery.</p>
          </div>
        </div>
        <button onClick={() => load(page)} className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-2">
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      <div className={card}>
        <div className="p-4 border-b border-slate-100"><h2 className="text-sm font-black text-slate-900">Seller-wise Summary</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[620px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                <th className="px-5 py-3">Seller</th>
                <th className="px-5 py-3">Free Delivery</th>
                <th className="px-5 py-3">Total Added</th>
                <th className="px-5 py-3">Active</th>
                <th className="px-5 py-3">Online Now</th>
                <th className="px-5 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody>
              {sellers.map((s) => (
                <tr key={s.sellerId} className={`border-b border-slate-50 ${sellerId === s.sellerId ? "bg-emerald-50/50" : ""}`}>
                  <td className="px-5 py-3"><p className="font-bold text-slate-900">{s.shopName}</p><p className="text-xs text-slate-500">{s.ownerName}</p></td>
                  <td className="px-5 py-3">
                    <span className={`text-[10px] font-black uppercase px-2 py-1 rounded-lg ${s.freeDelivery ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{s.freeDelivery ? "ON" : "OFF"}</span>
                  </td>
                  <td className="px-5 py-3 font-semibold text-slate-700">{s.total}</td>
                  <td className="px-5 py-3 font-semibold text-slate-700">{s.active}</td>
                  <td className="px-5 py-3 font-semibold text-emerald-600">{s.online}</td>
                  <td className="px-5 py-3 text-right">
                    <button onClick={() => setSellerId(sellerId === s.sellerId ? "" : s.sellerId)} className="text-xs font-bold text-brand-600 hover:underline">
                      {sellerId === s.sellerId ? "Show all" : "View boys"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && sellers.length === 0 && <p className="py-10 text-center text-sm font-bold text-slate-400">No seller has added delivery boys yet.</p>}
        </div>
      </div>

      <div className={card}>
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-black text-slate-900 mr-auto">Delivery Boys</h2>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile, vehicle no." className={`${input} pl-8 w-56`} />
          </div>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={input}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="removed">Removed by seller</option>
          </select>
          {sellerId && <button onClick={() => setSellerId("")} className="h-10 px-4 rounded-xl bg-slate-100 text-xs font-bold text-slate-700">Clear seller filter</button>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-100">
                <th className="px-5 py-3">Delivery Boy</th>
                <th className="px-5 py-3">Vehicle</th>
                <th className="px-5 py-3">Seller (Added By)</th>
                <th className="px-5 py-3">Added On</th>
                <th className="px-5 py-3">Delivered</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="border-b border-slate-50">
                  <td className="px-5 py-3"><p className="font-bold text-slate-900">{r.name}</p><p className="text-xs text-slate-500">{r.phone}</p></td>
                  <td className="px-5 py-3 text-slate-700 capitalize">{r.vehicleType}{r.vehicleNumber ? ` • ${r.vehicleNumber}` : ""}</td>
                  <td className="px-5 py-3">
                    <p className="font-semibold text-slate-900">{r.seller?.shopName || "-"}</p>
                    <p className="text-xs text-slate-500">{r.seller?.ownerName || ""}{r.seller?.phone ? ` • ${r.seller.phone}` : ""}</p>
                  </td>
                  <td className="px-5 py-3 text-xs text-slate-500">{r.addedAt ? new Date(r.addedAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-"}</td>
                  <td className="px-5 py-3 font-semibold text-slate-700">{r.deliveredOrders}</td>
                  <td className="px-5 py-3">
                    {!r.isActive ? (
                      <span className="text-[10px] font-black uppercase px-2 py-1 rounded-lg bg-rose-100 text-rose-700">Removed</span>
                    ) : (
                      <span className={`text-[10px] font-black uppercase px-2 py-1 rounded-lg ${r.isOnline ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{r.isOnline ? "Online" : "Offline"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && items.length === 0 && <p className="py-10 text-center text-sm font-bold text-slate-400">No delivery boys found.</p>}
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

export default SellerDeliveryBoys;
