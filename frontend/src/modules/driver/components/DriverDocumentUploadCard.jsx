import React, { useRef } from "react";
import { Upload, CheckCircle2, AlertCircle, Clock, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

const STATUS_BADGE = {
  approved: {
    label: "Verified",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: CheckCircle2,
  },
  rejected: {
    label: "Re-upload needed",
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    Icon: AlertCircle,
  },
  pending: {
    label: "Pending review",
    cls: "bg-amber-50 text-amber-700 border-amber-200",
    Icon: Clock,
  },
};

const DriverDocumentUploadCard = ({
  docKey,
  label,
  required = false,
  file,
  existingUrl,
  checkStatus,
  checkNote,
  isHighlighted = false,
  disabled = false,
  onSelectFile,
}) => {
  const inputRef = useRef(null);
  const previewUrl = file ? URL.createObjectURL(file) : existingUrl || "";
  const isPdf = file?.type === "application/pdf" || /\.pdf(\?|$)/i.test(previewUrl);
  const badge = existingUrl || file ? STATUS_BADGE[checkStatus] : null;

  return (
    <div
      className={cn(
        "rounded-2xl border p-3.5 transition-all",
        isHighlighted
          ? "border-rose-300 bg-rose-50/50"
          : previewUrl
            ? "border-blue-100 bg-slate-50/70"
            : "border-slate-200 bg-white",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-extrabold text-slate-900">{label}</span>
            {required ? (
              <span className="text-[10px] font-bold text-[#0b4fe8]">Required</span>
            ) : (
              <span className="text-[10px] font-medium text-slate-400">Optional</span>
            )}
          </div>
          {badge && (
            <span
              className={cn(
                "mt-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold",
                badge.cls,
              )}
            >
              <badge.Icon size={11} />
              {file ? "Ready to upload" : badge.label}
            </span>
          )}
          {checkNote && checkStatus === "rejected" && (
            <p className="mt-1 text-[11px] font-semibold text-rose-600">
              Note: {checkNote}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "shrink-0 flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all active:scale-95",
            disabled
              ? "bg-slate-100 text-slate-400 cursor-not-allowed"
              : previewUrl
                ? "bg-blue-50 text-[#0b4fe8] hover:bg-blue-100"
                : "bg-slate-900 text-white hover:bg-slate-800",
          )}
        >
          <Upload size={13} />
          {previewUrl ? "Replace" : "Upload"}
        </button>

        <input
          ref={inputRef}
          type="file"
          accept={docKey === "selfie" ? "image/*" : "image/*,.pdf"}
          capture={docKey === "selfie" ? "user" : undefined}
          className="hidden"
          onChange={(e) => {
            const selected = e.target.files?.[0];
            if (selected) onSelectFile?.(docKey, selected);
            e.target.value = "";
          }}
        />
      </div>

      {previewUrl && (
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {isPdf ? (
            <a
              href={previewUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 p-2.5 text-xs font-bold text-[#0b4fe8] hover:underline"
            >
              <FileText size={16} />
              <span>{file?.name || "View uploaded PDF document"}</span>
            </a>
          ) : (
            <img
              src={previewUrl}
              alt={label}
              className="h-28 w-full object-cover"
            />
          )}
        </div>
      )}
    </div>
  );
};

export default DriverDocumentUploadCard;
