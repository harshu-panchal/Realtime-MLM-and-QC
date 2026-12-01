import React, { useEffect, useState } from "react";
import { RefreshCw, Wallet } from "lucide-react";
import { toast } from "sonner";
import { driverApi } from "../services/driverApi";
import { formatInr } from "../utils/driverFormatting";

const INITIAL_HISTORY = {
  weeklyEarnings: 0,
  weeklyTripFees: 0,
  weeklyTripCount: 0,
  waitingToBePaid: 0,
  jobsDone: 0,
  onTimePercent: null,
  declinedCount: 0,
  codCashToDeposit: 0,
  codOrdersCount: 0,
  completedJobs: [],
};

const DriverHistory = () => {
  const [history, setHistory] = useState(INITIAL_HISTORY);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await driverApi.getHistory();
        const result = res.data?.result;
        if (active && result) {
          setHistory(result);
        }
      } catch (error) {
        if (active) {
          toast.error(error.response?.data?.message || "Failed to load earnings history");
        }
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-full bg-white px-4 pt-5 pb-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-[22px] font-bold text-slate-950 tracking-tight">
          History &amp; earnings
        </h1>
        {isLoading && <RefreshCw className="h-4 w-4 text-[#0b4fe8] animate-spin" />}
      </div>

      {/* Blue weekly earnings card matching reference screen 3 */}
      <div className="bg-gradient-to-br from-[#0b4fe8] via-[#0a46d6] to-[#0838b5] text-white rounded-2xl p-5 shadow-sm">
        <div className="text-xs font-semibold text-blue-100">Earnings this week</div>
        <div className="text-[32px] font-extrabold tracking-tight mt-1 leading-none">
          {formatInr(history.weeklyEarnings)}
        </div>
        <div className="text-xs text-blue-100/90 mt-2">Last 7 days, after commission</div>
      </div>

      {/* This week in detail */}
      <div className="bg-slate-50 border border-slate-100 rounded-2xl p-4 space-y-3">
        <div className="text-[13px] font-bold text-slate-950">This week in detail</div>
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            Trip fees ({history.weeklyTripCount || 0}{" "}
            {history.weeklyTripCount === 1 ? "trip" : "trips"})
          </span>
          <span className="font-semibold text-slate-800">
            {formatInr(history.weeklyTripFees)}
          </span>
        </div>
        <div className="border-t border-slate-200/70 pt-2.5 flex items-center justify-between text-[13px]">
          <span className="font-bold text-slate-950">Your earnings</span>
          <span className="font-extrabold text-slate-950">
            {formatInr(history.weeklyEarnings)}
          </span>
        </div>
      </div>

      {/* Waiting to be paid */}
      <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-[13px] font-bold text-emerald-800">Waiting to be paid</div>
          <div className="text-[11px] text-emerald-700 mt-0.5">
            Paid by the office, outside this app
          </div>
        </div>
        <div className="text-lg font-extrabold text-emerald-700 shrink-0">
          {formatInr(history.waitingToBePaid)}
        </div>
      </div>

      {/* 3 Metric tiles */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-slate-50 border border-slate-100 rounded-2xl py-3.5 px-2 text-center">
          <div className="text-lg font-extrabold text-slate-950">{history.jobsDone ?? 0}</div>
          <div className="text-[11px] font-medium text-slate-500 mt-0.5">Jobs done</div>
        </div>
        <div className="bg-slate-50 border border-slate-100 rounded-2xl py-3.5 px-2 text-center">
          <div className="text-lg font-extrabold text-slate-950">
            {history.onTimePercent !== null && history.onTimePercent !== undefined
              ? `${history.onTimePercent}%`
              : "—"}
          </div>
          <div className="text-[11px] font-medium text-slate-500 mt-0.5">On time</div>
        </div>
        <div className="bg-slate-50 border border-slate-100 rounded-2xl py-3.5 px-2 text-center">
          <div className="text-lg font-extrabold text-slate-950">
            {history.declinedCount ?? 0}
          </div>
          <div className="text-[11px] font-medium text-slate-500 mt-0.5">Declined</div>
        </div>
      </div>

      {/* Cash to deposit */}
      <div className="bg-[#fff4d6] border border-[#f8e1a6] rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Wallet className="h-5 w-5 text-[#9a6b00] shrink-0" />
          <div>
            <div className="text-[13px] font-bold text-[#755100]">Cash to deposit</div>
            <div className="text-[11px] text-[#8a6510] mt-0.5">
              {history.codOrdersCount || 0} COD orders
            </div>
          </div>
        </div>
        <div className="text-lg font-extrabold text-[#755100] shrink-0">
          {formatInr(history.codCashToDeposit)}
        </div>
      </div>

      {/* Completed jobs */}
      <div className="space-y-3 pt-1">
        <h2 className="text-sm font-bold text-slate-950">Completed jobs</h2>

        {!isLoading && (!history.completedJobs || history.completedJobs.length === 0) ? (
          <div className="py-8 text-center text-xs font-medium text-slate-500">
            Your finished jobs will show here.
          </div>
        ) : (
          <div className="space-y-2.5">
            {(history.completedJobs || []).map((job) => {
              const doneDate = job.deliveredAt || job.updatedAt;
              return (
                <div
                  key={job._id}
                  className="bg-slate-50 border border-slate-100 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-[#0b4fe8]">
                        {job.bookingNumber}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {doneDate ? new Date(doneDate).toLocaleDateString("en-IN") : ""}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 truncate mt-0.5">
                      {job.serviceName || "Laundry Pickup & Drop"} • {job.customerName}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          job.payoutSettled
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {job.payoutSettled ? "Payout Paid" : "Payout Pending"}
                      </span>
                      {job.paymentMode === "COD" && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                          COD {job.codDeposited ? "Deposited" : "Pending"}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-sm font-extrabold text-emerald-700 shrink-0">
                    +{formatInr(job.driverEarning || job.driverTripFee || 0)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default DriverHistory;
