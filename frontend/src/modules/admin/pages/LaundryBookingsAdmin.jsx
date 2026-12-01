import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Truck,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Pagination from "@shared/components/ui/Pagination";
import { adminApi } from "../services/adminApi";

const BOOKING_STATUS_OPTIONS = [
  "all",
  "pending_assignment",
  "pickup_assigned",
  "pickup_started",
  "picked_up",
  "processing",
  "drop_assigned",
  "out_for_delivery",
  "delivered",
  "cancelled",
];

function formatAddress(addr) {
  if (!addr) return "—";
  if (typeof addr === "string") return addr;
  return [addr.addressLine, addr.area, addr.city, addr.pincode].filter(Boolean).join(", ");
}

function getBookingVariant(status) {
  if (status === "delivered") return "success";
  if (status === "pending_assignment") return "warning";
  if (status === "cancelled") return "danger";
  return "info";
}

const INITIAL_FORM = {
  customerName: "",
  customerPhone: "",
  addressLine: "",
  area: "",
  city: "",
  pincode: "",
  serviceCategory: "",
  serviceName: "Wash & Fold",
  totalAmount: "299",
  paymentMode: "COD",
  driverTripFee: "40",
  pickupSlot: "Today, 4 PM - 6 PM",
  dropSlot: "Tomorrow, 5 PM - 7 PM",
  driverId: "",
};

const LaundryBookingsAdmin = () => {
  const [bookings, setBookings] = useState([]);
  const [verifiedDrivers, setVerifiedDrivers] = useState([]);
  const [laundryCategories, setLaundryCategories] = useState([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(INITIAL_FORM);
  const [assignModalBooking, setAssignModalBooking] = useState(null);
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const loadBookings = useCallback(
    async (requestedPage = 1) => {
      setIsLoading(true);
      try {
        const res = await adminApi.getLaundryBookings({
          status: statusFilter,
          search: searchTerm.trim() || undefined,
          page: requestedPage,
          limit: pageSize,
        });
        const result = res.data?.result || {};
        setBookings(Array.isArray(result.items) ? result.items : []);
        setTotal(result.total || 0);
        setPage(result.page || requestedPage);
      } catch (error) {
        toast.error(error.response?.data?.message || "Failed to load laundry bookings");
      } finally {
        setIsLoading(false);
      }
    },
    [statusFilter, searchTerm, pageSize],
  );

  const loadSupportData = useCallback(async () => {
    try {
      const [driversRes, catsRes] = await Promise.all([
        adminApi.getDrivers({ verificationStatus: "approved", limit: 200 }),
        adminApi.getCategories({ businessType: "ecommerce", flat: true }),
      ]);
      setVerifiedDrivers(driversRes.data?.result?.items || []);
      const rawCats = catsRes.data?.result || catsRes.data?.results || [];
      setLaundryCategories(Array.isArray(rawCats) ? rawCats : []);
    } catch {
      // Non-blocking support data
    }
  }, []);

  useEffect(() => {
    loadSupportData();
  }, [loadSupportData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadBookings(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [loadBookings]);

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!createForm.customerName.trim() || !createForm.customerPhone.trim()) {
      toast.error("Customer name and phone are required");
      return;
    }

    setIsSaving(true);
    try {
      const selectedCat = laundryCategories.find((c) => c._id === createForm.serviceCategory);
      await adminApi.createLaundryBooking({
        customerName: createForm.customerName.trim(),
        customerPhone: createForm.customerPhone.trim(),
        pickupAddress: {
          addressLine: createForm.addressLine.trim(),
          area: createForm.area.trim(),
          city: createForm.city.trim(),
          pincode: createForm.pincode.trim(),
        },
        serviceCategory: createForm.serviceCategory || null,
        serviceName: selectedCat?.name || createForm.serviceName.trim() || "Laundry Service",
        totalAmount: Number(createForm.totalAmount || 0),
        paymentMode: createForm.paymentMode,
        driverTripFee: Number(createForm.driverTripFee || 40),
        pickupSlot: createForm.pickupSlot.trim(),
        dropSlot: createForm.dropSlot.trim(),
        driverId: createForm.driverId || null,
      });
      toast.success("Laundry pickup & drop booking created");
      setIsCreateOpen(false);
      setCreateForm(INITIAL_FORM);
      await loadBookings(1);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to create booking");
    } finally {
      setIsSaving(false);
    }
  };

  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!assignModalBooking?._id || !selectedDriverId) {
      toast.error("Select a verified driver");
      return;
    }
    setIsSaving(true);
    try {
      await adminApi.assignLaundryBooking(assignModalBooking._id, {
        driverId: selectedDriverId,
      });
      toast.success("Driver assigned to laundry booking");
      setAssignModalBooking(null);
      setSelectedDriverId("");
      await loadBookings(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to assign driver");
    } finally {
      setIsSaving(false);
    }
  };

  const handleHubStatus = async (bookingId, status) => {
    try {
      await adminApi.updateLaundryBookingStatus(bookingId, { status });
      toast.success(`Status updated to ${status.replace(/_/g, " ")}`);
      await loadBookings(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update status");
    }
  };

  const handleSettle = async (booking, options) => {
    try {
      await adminApi.settleLaundryBooking(booking._id, options);
      toast.success("Settlement recorded");
      await loadBookings(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update settlement");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Laundry Pickups &amp; Drops Dispatch
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Create laundry bookings, assign verified drivers, track pickup/hub/drop states, and settle driver payouts or COD deposits.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadBookings(page)}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs"
          >
            <Plus className="h-4 w-4" />
            Dispatch Pickup Booking
          </button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search booking #, customer name, phone or service..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm bg-white outline-none"
        >
          {BOOKING_STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st === "all" ? "All Booking Statuses" : st.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </Card>

      {/* Bookings Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4">Booking</th>
                <th className="py-3.5 px-4">Customer &amp; Address</th>
                <th className="py-3.5 px-4">Driver</th>
                <th className="py-3.5 px-4">Amount &amp; Payout</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    Loading laundry bookings...
                  </td>
                </tr>
              ) : bookings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    No laundry bookings found. Use &ldquo;Dispatch Pickup Booking&rdquo; to create one.
                  </td>
                </tr>
              ) : (
                bookings.map((b) => (
                  <tr key={b._id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-blue-600 text-xs">{b.bookingNumber}</div>
                      <div className="font-semibold text-slate-900 mt-0.5">{b.serviceName}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {b.pickupSlot || "Flexible slot"}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-bold text-slate-900">
                        {b.customerName} ({b.customerPhone})
                      </div>
                      <div className="text-slate-500 flex items-start gap-1 mt-0.5 max-w-xs">
                        <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span>{formatAddress(b.pickupAddress)}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {b.driver ? (
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-1">
                            <Truck className="h-3.5 w-3.5 text-blue-600" />
                            {b.driver.name}
                          </div>
                          <div className="text-slate-500">
                            {b.driver.phone} • {b.driver.isOnline ? "Online" : "Offline"}
                          </div>
                        </div>
                      ) : (
                        <span className="text-amber-700 font-semibold">Unassigned</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs space-y-1">
                      <div className="font-bold text-slate-900">
                        ₹{b.totalAmount} ({b.paymentMode})
                      </div>
                      <div className="text-slate-500">Driver fee: ₹{b.driverTripFee ?? 40}</div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {b.status === "delivered" && (
                          <Badge variant={b.payoutSettled ? "success" : "warning"}>
                            {b.payoutSettled ? "Payout Paid" : "Payout Pending"}
                          </Badge>
                        )}
                        {b.paymentMode === "COD" && b.codCollected && (
                          <Badge variant={b.codDeposited ? "success" : "warning"}>
                            {b.codDeposited ? "COD Deposited" : "COD with Driver"}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge variant={getBookingVariant(b.status)}>
                        {b.status.replace(/_/g, " ")}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        {b.status !== "delivered" && b.status !== "cancelled" && (
                          <button
                            type="button"
                            onClick={() => {
                              setAssignModalBooking(b);
                              setSelectedDriverId(b.driver?._id || "");
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            {b.driver ? "Reassign" : "Assign Driver"}
                          </button>
                        )}

                        {b.status === "picked_up" && (
                          <button
                            type="button"
                            onClick={() => handleHubStatus(b._id, "processing")}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
                          >
                            Mark Processing
                          </button>
                        )}

                        {b.status === "processing" && b.driver && (
                          <button
                            type="button"
                            onClick={() => handleHubStatus(b._id, "drop_assigned")}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold"
                          >
                            Ready for Drop
                          </button>
                        )}

                        {b.status === "delivered" && !b.payoutSettled && (
                          <button
                            type="button"
                            onClick={() => handleSettle(b, { settlePayout: true })}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Settle Payout
                          </button>
                        )}

                        {b.paymentMode === "COD" && b.codCollected && !b.codDeposited && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSettle(b, { settlePayout: b.payoutSettled, markCodDeposited: true })
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-amber-600 text-white text-[11px] font-bold"
                          >
                            COD Received
                          </button>
                        )}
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
          onPageChange={(nextPage) => loadBookings(nextPage)}
        />
      </Card>

      {/* Create Booking Modal */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-xl bg-white rounded-2xl p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">
                Dispatch Laundry Pickup Booking
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  value={createForm.customerName}
                  onChange={(e) => setCreateForm((p) => ({ ...p, customerName: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Customer Phone *
                </label>
                <input
                  type="tel"
                  required
                  value={createForm.customerPhone}
                  onChange={(e) => setCreateForm((p) => ({ ...p, customerPhone: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Pickup &amp; Drop Address Line
                </label>
                <input
                  type="text"
                  value={createForm.addressLine}
                  onChange={(e) => setCreateForm((p) => ({ ...p, addressLine: e.target.value }))}
                  placeholder="House/Flat No, Street, Landmark"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Area</label>
                <input
                  type="text"
                  value={createForm.area}
                  onChange={(e) => setCreateForm((p) => ({ ...p, area: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  value={createForm.city}
                  onChange={(e) => setCreateForm((p) => ({ ...p, city: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Laundry Category
                </label>
                <select
                  value={createForm.serviceCategory}
                  onChange={(e) => {
                    const catId = e.target.value;
                    const cat = laundryCategories.find((c) => c._id === catId);
                    setCreateForm((p) => ({
                      ...p,
                      serviceCategory: catId,
                      serviceName: cat?.name || p.serviceName,
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                >
                  <option value="">Custom service name</option>
                  {laundryCategories.map((cat) => (
                    <option key={cat._id} value={cat._id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Service Name
                </label>
                <input
                  type="text"
                  value={createForm.serviceName}
                  onChange={(e) => setCreateForm((p) => ({ ...p, serviceName: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Order Amount (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  value={createForm.totalAmount}
                  onChange={(e) => setCreateForm((p) => ({ ...p, totalAmount: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Payment Mode
                </label>
                <select
                  value={createForm.paymentMode}
                  onChange={(e) => setCreateForm((p) => ({ ...p, paymentMode: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                >
                  <option value="COD">COD (Cash on Delivery)</option>
                  <option value="ONLINE">Paid Online</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Driver Trip Fee (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  value={createForm.driverTripFee}
                  onChange={(e) => setCreateForm((p) => ({ ...p, driverTripFee: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Assign Verified Driver
                </label>
                <select
                  value={createForm.driverId}
                  onChange={(e) => setCreateForm((p) => ({ ...p, driverId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white outline-none"
                >
                  <option value="">Broadcast to all online drivers</option>
                  {verifiedDrivers.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.name} ({d.phone}) — {d.isOnline ? "Online" : "Offline"}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold disabled:opacity-60"
              >
                {isSaving ? "Creating..." : "Create & Dispatch"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Driver Modal */}
      {assignModalBooking && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAssignSubmit}
            className="w-full max-w-md bg-white rounded-2xl p-6 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Assign Driver to {assignModalBooking.bookingNumber}
            </h3>
            <select
              value={selectedDriverId}
              onChange={(e) => setSelectedDriverId(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none"
            >
              <option value="">Select verified driver...</option>
              {verifiedDrivers.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name} ({d.vehicleNumber || "No plate"}) • {d.isOnline ? "Online" : "Offline"}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignModalBooking(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold disabled:opacity-60"
              >
                {isSaving ? "Assigning..." : "Assign Driver"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default LaundryBookingsAdmin;
