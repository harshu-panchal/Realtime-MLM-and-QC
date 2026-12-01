import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import Card from "@shared/components/ui/Card";
import Badge from "@shared/components/ui/Badge";
import Pagination from "@shared/components/ui/Pagination";
import { adminApi } from "../services/adminApi";

const STATUS_TABS = [
  { key: "pending", label: "Pending Review" },
  { key: "rejected", label: "Rejected" },
  { key: "incomplete", label: "Incomplete Docs" },
  { key: "approved", label: "Verified" },
  { key: "all", label: "All Drivers" },
];

const DOCUMENT_FIELDS = [
  { key: "selfie", checkKey: "selfie", label: "Driver Selfie / Photo" },
  { key: "aadharFront", checkKey: "aadhar", label: "Aadhaar Card (Front)" },
  { key: "aadharBack", checkKey: "aadhar", label: "Aadhaar Card (Back)" },
  { key: "panCard", checkKey: "pan", label: "PAN Card" },
  { key: "drivingLicense", checkKey: "drivingLicense", label: "Driving License" },
  { key: "vehicleRc", checkKey: "vehicleRc", label: "Vehicle RC" },
];

function getStatusVariant(status) {
  switch (status) {
    case "approved":
      return "success";
    case "pending":
      return "warning";
    case "rejected":
    case "suspended":
      return "danger";
    default:
      return "neutral";
  }
}

const DriverVerificationQueue = () => {
  const [drivers, setDrivers] = useState([]);
  const [counts, setCounts] = useState({
    all: 0,
    incomplete: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
  });
  const [statusTab, setStatusTab] = useState("pending");
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  // Review Modal
  const [reviewDriver, setReviewDriver] = useState(null);
  const [approvalNote, setApprovalNote] = useState("");
  const [payoutPerTrip, setPayoutPerTrip] = useState("40");
  const [rejectionReason, setRejectionReason] = useState("");
  const [flaggedCheckKeys, setFlaggedCheckKeys] = useState([]);
  const [documentNotes, setDocumentNotes] = useState({});
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  const fetchDrivers = useCallback(
    async (requestedPage = 1) => {
      setIsLoading(true);
      try {
        const res = await adminApi.getDrivers({
          verificationStatus: statusTab,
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
        toast.error(error.response?.data?.message || "Failed to load verification queue");
      } finally {
        setIsLoading(false);
      }
    },
    [statusTab, searchTerm, pageSize],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDrivers(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [fetchDrivers]);

  const openReviewModal = async (driver) => {
    setReviewDriver(driver);
    setApprovalNote(driver.verificationNote || "");
    setPayoutPerTrip(String(driver.payoutPerTrip ?? 40));
    setRejectionReason(driver.rejectionReason || "");
    setFlaggedCheckKeys(Array.isArray(driver.rejectedFields) ? driver.rejectedFields : []);
    const initialDocNotes = {};
    Object.entries(driver.documentChecks || {}).forEach(([k, v]) => {
      if (v?.note) initialDocNotes[k] = v.note;
    });
    setDocumentNotes(initialDocNotes);

    try {
      const res = await adminApi.getDriverDetail(driver._id);
      if (res.data?.result) {
        setReviewDriver(res.data.result);
      }
    } catch {
      // keep list snapshot if detail fetch fails
    }
  };

  const toggleFlagKey = (checkKey) => {
    setFlaggedCheckKeys((prev) =>
      prev.includes(checkKey) ? prev.filter((k) => k !== checkKey) : [...prev, checkKey],
    );
  };

  const handleApprove = async () => {
    if (!reviewDriver?._id) return;
    setIsSubmittingAction(true);
    try {
      await adminApi.approveDriver(reviewDriver._id, {
        note: approvalNote.trim() || undefined,
        payoutPerTrip: Number(payoutPerTrip) >= 0 ? Number(payoutPerTrip) : 40,
      });
      toast.success(`${reviewDriver.name} is now verified and approved for laundry jobs`);
      setReviewDriver(null);
      await fetchDrivers(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to approve driver");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleReject = async () => {
    if (!reviewDriver?._id) return;
    if (!rejectionReason.trim()) {
      toast.error("Please enter a clear rejection reason for the driver");
      return;
    }
    setIsSubmittingAction(true);
    try {
      await adminApi.rejectDriver(reviewDriver._id, {
        reason: rejectionReason.trim(),
        rejectedFields: flaggedCheckKeys,
        documentNotes,
      });
      toast.success(`Verification rejected for ${reviewDriver.name}`);
      setReviewDriver(null);
      await fetchDrivers(page);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to reject verification");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Laundry Driver Verification Queue
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Inspect KYC documents, driving licenses, vehicle plates and approve drivers before they go online.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fetchDrivers(page)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          Refresh Queue
        </button>
      </div>

      {/* Status Filter Tabs + Search */}
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {STATUS_TABS.map((tab) => {
            const count = counts[tab.key] ?? 0;
            const active = statusTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusTab(tab.key)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 ${
                  active
                    ? "bg-blue-600 text-white shadow-xs"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                    active ? "bg-white/20 text-white" : "bg-white text-slate-700"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by name, phone, plate number or city..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>
      </Card>

      {/* Queue Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4">Driver</th>
                <th className="py-3.5 px-4">Vehicle &amp; KYC IDs</th>
                <th className="py-3.5 px-4">City / Area</th>
                <th className="py-3.5 px-4">Documents</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Submitted</th>
                <th className="py-3.5 px-4 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Loading driver verification requests...
                  </td>
                </tr>
              ) : drivers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    No drivers found in this verification queue.
                  </td>
                </tr>
              ) : (
                drivers.map((driver) => {
                  const uploadedCount = Object.values(driver.documents || {}).filter(Boolean).length;
                  const totalDocs = DOCUMENT_FIELDS.length;
                  return (
                    <tr key={driver._id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{driver.name}</div>
                        <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3" />
                          {driver.phone}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs space-y-0.5">
                        <div className="font-semibold text-slate-800 flex items-center gap-1">
                          <Truck className="h-3.5 w-3.5 text-blue-600" />
                          {String(driver.vehicleType || "two_wheeler").replace(/_/g, " ")} •{" "}
                          {driver.vehicleNumber || "No plate"}
                        </div>
                        <div className="text-slate-500">
                          DL: {driver.drivingLicenseNumber || "—"} | PAN: {driver.panNumber || "—"}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        <div className="flex items-start gap-1">
                          <MapPin className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                          <span>{driver.currentArea || driver.city || "Not set"}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">
                          <FileCheck2 className="h-3.5 w-3.5 text-blue-600" />
                          {uploadedCount} / {totalDocs} uploaded
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge variant={getStatusVariant(driver.verificationStatus)}>
                          {driver.verificationStatus}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500">
                        {driver.submittedAt
                          ? new Date(driver.submittedAt).toLocaleDateString("en-IN")
                          : "Not submitted"}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openReviewModal(driver)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })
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

      {/* Review & Verify Modal */}
      {reviewDriver && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto shadow-2xl border border-slate-200">
            {/* Modal Header */}
            <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-bold text-slate-900">
                    Verify Driver: {reviewDriver.name}
                  </h2>
                  <Badge variant={getStatusVariant(reviewDriver.verificationStatus)}>
                    {reviewDriver.verificationStatus}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Phone: {reviewDriver.phone} • Vehicle:{" "}
                  {String(reviewDriver.vehicleType || "").replace(/_/g, " ")} (
                  {reviewDriver.vehicleNumber || "No plate"})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewDriver(null)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* KYC Summary */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs">
                <div>
                  <div className="text-slate-500">Aadhaar Number</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {reviewDriver.aadharNumber || "Not provided"}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">PAN Number</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {reviewDriver.panNumber || "Not provided"}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Driving License</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {reviewDriver.drivingLicenseNumber || "Not provided"}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Address / City</div>
                  <div className="font-bold text-slate-900 mt-0.5 truncate">
                    {reviewDriver.city || reviewDriver.address || "Not provided"}
                  </div>
                </div>
              </div>

              {/* Uploaded Document Inspection */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    Uploaded KYC Documents
                  </h3>
                  <span className="text-xs text-slate-500">
                    Check any faulty document to request re-upload on rejection
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {DOCUMENT_FIELDS.map((doc) => {
                    const url = reviewDriver.documents?.[doc.key];
                    const check = reviewDriver.documentChecks?.[doc.checkKey];
                    const isFlagged = flaggedCheckKeys.includes(doc.checkKey);

                    return (
                      <div
                        key={doc.key}
                        className={`rounded-2xl border p-3.5 space-y-2.5 ${
                          isFlagged
                            ? "border-rose-300 bg-rose-50/50"
                            : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900">{doc.label}</span>
                          {check?.status && (
                            <Badge variant={getStatusVariant(check.status)}>{check.status}</Badge>
                          )}
                        </div>

                        {url ? (
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="block relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100 h-36 group"
                          >
                            <img
                              src={url}
                              alt={doc.label}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-2 right-2 bg-slate-900/80 text-white text-[10px] font-bold px-2 py-1 rounded-lg inline-flex items-center gap-1 opacity-90 group-hover:opacity-100">
                              Open <ExternalLink className="h-3 w-3" />
                            </span>
                          </a>
                        ) : (
                          <div className="h-36 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center text-xs text-slate-400">
                            Not uploaded
                          </div>
                        )}

                        <label className="flex items-center gap-2 text-xs font-semibold text-rose-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isFlagged}
                            onChange={() => toggleFlagKey(doc.checkKey)}
                            className="rounded border-rose-300"
                          />
                          Flag for re-upload
                        </label>

                        {isFlagged && (
                          <input
                            type="text"
                            value={documentNotes[doc.checkKey] || ""}
                            onChange={(e) =>
                              setDocumentNotes((prev) => ({
                                ...prev,
                                [doc.checkKey]: e.target.value,
                              }))
                            }
                            placeholder="Note for driver (e.g. Blurry photo)"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-xs outline-none"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Timeline */}
              {Array.isArray(reviewDriver.verificationTimeline) &&
                reviewDriver.verificationTimeline.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-slate-900">Verification History</h3>
                    <div className="bg-slate-50 rounded-2xl p-4 space-y-2 max-h-40 overflow-y-auto border border-slate-200">
                      {[...reviewDriver.verificationTimeline]
                        .reverse()
                        .map((entry, idx) => (
                          <div
                            key={`${entry.status}-${idx}`}
                            className="flex items-start justify-between gap-3 text-xs"
                          >
                            <div className="flex items-start gap-2">
                              <Clock className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                              <div>
                                <span className="font-bold uppercase text-slate-800">
                                  {entry.status}
                                </span>
                                {entry.note && (
                                  <p className="text-slate-600 mt-0.5">{entry.note}</p>
                                )}
                              </div>
                            </div>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {entry.createdAt
                                ? new Date(entry.createdAt).toLocaleString("en-IN")
                                : ""}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

              {/* Approve / Reject Decision Panels */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                {/* Approve */}
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                    <ShieldCheck className="h-4 w-4" />
                    Approve &amp; Verify Driver
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Payout Per Trip (₹)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={payoutPerTrip}
                        onChange={(e) => setPayoutPerTrip(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Approval Note
                      </label>
                      <input
                        type="text"
                        value={approvalNote}
                        onChange={(e) => setApprovalNote(e.target.value)}
                        placeholder="KYC verified"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isSubmittingAction}
                    onClick={handleApprove}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {isSubmittingAction ? "Saving..." : "Approve & Verify"}
                  </button>
                </div>

                {/* Reject */}
                <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-rose-800 font-bold text-sm">
                    <ShieldAlert className="h-4 w-4" />
                    Reject Verification
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Rejection Reason *
                    </label>
                    <input
                      type="text"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="e.g. Driving License photo is blurry or expired"
                      className="w-full px-3 py-2 rounded-xl border border-rose-200 bg-white text-sm outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isSubmittingAction}
                    onClick={handleReject}
                    className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <XCircle className="h-4 w-4" />
                    {isSubmittingAction ? "Saving..." : "Reject & Request Re-upload"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default DriverVerificationQueue;
