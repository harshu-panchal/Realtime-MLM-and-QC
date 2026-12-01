import React, { useCallback, useEffect, useState } from "react";
import {
  Ban,
  Eye,
  MapPin,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Pagination from "@shared/components/ui/Pagination";
import { adminApi } from "../services/adminApi";

function getBadgeVariant(status) {
  if (status === "approved") return "success";
  if (status === "pending") return "warning";
  if (status === "rejected" || status === "suspended") return "danger";
  return "neutral";
}

const ActiveDrivers = () => {
  const [drivers, setDrivers] = useState([]);
  const [counts, setCounts] = useState({
    all: 0,
    incomplete: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  });
  const [verificationFilter, setVerificationFilter] = useState("approved");
  const [onlineFilter, setOnlineFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const [detailDriver, setDetailDriver] = useState(null);
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  const fetchDrivers = useCallback(
    async (requestedPage = 1) => {
      setIsLoading(true);
      try {
        const res = await adminApi.getDrivers({
          verificationStatus: verificationFilter,
          onlineStatus: onlineFilter,
          search: searchTerm.trim() || undefined,
          page: requestedPage,
          limit: pageSize,
        });
        const result = res.data?.result || {};
        setDrivers(Array.isArray(result.items) ? result.items : []);
        if (result.counts) setCounts(result.counts);
        setTotal(result.total || 0);
        setPage(result.page || requestedPage);
      } catch (error) {
        toast.error(error.response?.data?.message || "Failed to load drivers");
      } finally {
        setIsLoading(false);
      }
    },
    [verificationFilter, onlineFilter, searchTerm, pageSize],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDrivers(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchDrivers]);

  const openDetail = async (driver) => {
    setDetailDriver(driver);
    try {
      const res = await adminApi.getDriverDetail(driver._id);
      if (res.data?.result) setDetailDriver(res.data.result);
    } catch {
      // Fallback to list snapshot
    }
  };

  const handleSuspendSubmit = async (e) => {
    e.preventDefault();
    if (!suspendTarget) return;
    setIsBusy(true);
    try {
      await adminApi.suspendDriver(suspendTarget._id, {
        reason: suspendReason.trim() || "Suspended by admin",
      });
      toast.success(`${suspendTarget.name} suspended`);
      setSuspendTarget(null);
      setSuspendReason("");
      await fetchDrivers(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to suspend driver");
    } finally {
      setIsBusy(false);
    }
  };

  const handleReactivate = async (driver) => {
    setIsBusy(true);
    try {
      await adminApi.reactivateDriver(driver._id);
      toast.success(`${driver.name} reactivated`);
      await fetchDrivers(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to reactivate driver");
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = async (driver) => {
    if (!window.confirm(`Permanently delete driver ${driver.name}?`)) return;
    setIsBusy(true);
    try {
      await adminApi.deleteDriver(driver._id);
      toast.success("Driver deleted");
      await fetchDrivers(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to delete driver");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Laundry Drivers Directory</h1>
          <p className="text-sm text-slate-500 mt-1">
            Manage verified pickup &amp; drop drivers, live online status, payout rates and suspensions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchDrivers(page)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500">Total Drivers</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{counts.all}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-emerald-600">Verified &amp; Active</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">{counts.approved}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-amber-600">Pending Review</div>
          <div className="text-2xl font-bold text-amber-700 mt-1">{counts.pending}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-rose-600">Rejected</div>
          <div className="text-2xl font-bold text-rose-700 mt-1">{counts.rejected}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500">Suspended</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{counts.suspended}</div>
        </Card>
      </div>

      {/* Filter Bar */}
      <Card className="p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search driver name, phone, plate or area..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <select
          value={verificationFilter}
          onChange={(e) => setVerificationFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="approved">Verified / Approved</option>
          <option value="pending">Pending Review</option>
          <option value="rejected">Rejected</option>
          <option value="incomplete">Incomplete</option>
          <option value="suspended">Suspended</option>
        </select>

        <select
          value={onlineFilter}
          onChange={(e) => setOnlineFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
        >
          <option value="all">Online + Offline</option>
          <option value="online">Online Now</option>
          <option value="offline">Offline</option>
        </select>
      </Card>

      {/* Drivers Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4">Driver</th>
                <th className="py-3.5 px-4">Vehicle</th>
                <th className="py-3.5 px-4">Location</th>
                <th className="py-3.5 px-4">Verification</th>
                <th className="py-3.5 px-4">Availability</th>
                <th className="py-3.5 px-4">Trip Rate</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading drivers...
                  </td>
                </tr>
              ) : drivers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    No drivers match your filters.
                  </td>
                </tr>
              ) : (
                drivers.map((driver) => (
                  <tr key={driver._id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900">{driver.name}</div>
                      <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                        <Phone className="h-3 w-3" />
                        {driver.phone}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-semibold text-slate-800 flex items-center gap-1">
                        <Truck className="h-3.5 w-3.5 text-blue-600" />
                        {String(driver.vehicleType || "two_wheeler").replace(/_/g, " ")}
                      </div>
                      <div className="text-slate-500">{driver.vehicleNumber || "No plate"}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                      <div className="flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {driver.currentArea || driver.city || "Not reported"}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge variant={getBadgeVariant(driver.verificationStatus)}>
                        {driver.verificationStatus}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge variant={driver.isOnline ? "success" : "neutral"}>
                        {driver.isOnline ? "Online" : "Offline"}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-bold text-slate-900">
                      ₹{driver.payoutPerTrip ?? 40}/trip
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openDetail(driver)}
                          title="Inspect profile & docs"
                          className="p-2 rounded-lg hover:bg-slate-100 text-slate-600"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        {driver.verificationStatus === "suspended" ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReactivate(driver)}
                            title="Reactivate driver"
                            className="p-2 rounded-lg hover:bg-emerald-50 text-emerald-700"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setSuspendReason("");
                              setSuspendTarget(driver);
                            }}
                            title="Suspend driver"
                            className="p-2 rounded-lg hover:bg-amber-50 text-amber-700"
                          >
                            <Ban className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDelete(driver)}
                          title="Delete driver"
                          className="p-2 rounded-lg hover:bg-rose-50 text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={page}
          totalItems={total}
          pageSize={pageSize}
          onPageChange={(nextPage) => fetchDrivers(nextPage)}
        />
      </Card>

      {/* Driver Detail Modal */}
      {detailDriver && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{detailDriver.name}</h2>
                <p className="text-xs text-slate-500">
                  {detailDriver.phone} • {detailDriver.email || "No email"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailDriver(null)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailDriver.stats && (
              <div className="grid grid-cols-3 gap-3 text-center bg-slate-50 rounded-2xl p-3 border border-slate-200">
                <div>
                  <div className="text-lg font-bold text-slate-900">
                    {detailDriver.stats.completedJobsCount ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">Completed Jobs</div>
                </div>
                <div>
                  <div className="text-lg font-bold text-blue-600">
                    {detailDriver.stats.activeJobsCount ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">Active Jobs</div>
                </div>
                <div>
                  <div className="text-lg font-bold text-emerald-700">
                    ₹{detailDriver.payoutPerTrip ?? 40}
                  </div>
                  <div className="text-[11px] text-slate-500">Per Trip Rate</div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-2xl p-4 border border-slate-200">
              <div>
                <span className="text-slate-500">Vehicle:</span>{" "}
                <strong className="text-slate-900">
                  {String(detailDriver.vehicleType || "").replace(/_/g, " ")} (
                  {detailDriver.vehicleNumber || "N/A"})
                </strong>
              </div>
              <div>
                <span className="text-slate-500">License:</span>{" "}
                <strong className="text-slate-900">
                  {detailDriver.drivingLicenseNumber || "N/A"}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Aadhaar:</span>{" "}
                <strong className="text-slate-900">{detailDriver.aadharNumber || "N/A"}</strong>
              </div>
              <div>
                <span className="text-slate-500">PAN:</span>{" "}
                <strong className="text-slate-900">{detailDriver.panNumber || "N/A"}</strong>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">Address:</span>{" "}
                <strong className="text-slate-900">{detailDriver.address || "Not provided"}</strong>
              </div>
            </div>

            <div className="flex items-center justify-between bg-slate-50 rounded-xl px-4 py-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-700">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Verification: {detailDriver.verificationStatus}
              </div>
              <button
                type="button"
                onClick={() => setDetailDriver(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-900 text-white font-bold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Suspend Modal */}
      {suspendTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSuspendSubmit}
            className="w-full max-w-md bg-white rounded-2xl p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Suspend {suspendTarget.name}?
            </h3>
            <p className="text-xs text-slate-500">
              Suspended drivers are forced offline and cannot accept pickup or delivery bookings until reactivated.
            </p>
            <textarea
              rows={3}
              required
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="Reason for suspension..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-amber-500/30"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold disabled:opacity-60"
              >
                {isBusy ? "Suspending..." : "Suspend Driver"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default ActiveDrivers;
