import React from "react";
import { LAUNDRY_PRICING_UNIT_OPTIONS } from "../../utils/categoryBusinessType";

const LaundryCategoryFields = ({ formData, setFormData, compact = false }) => {
  if (formData?.businessType !== "laundry") return null;

  return (
    <div
      className={
        compact
          ? "space-y-3 rounded-2xl border border-blue-100 bg-blue-50/50 p-4"
          : "space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4"
      }
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-blue-700">
          Laundry Service &amp; Pricing
        </span>
        <span className="text-[11px] font-medium text-blue-600">
          Shown on Laundry screen
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-gray-700">
            Service Price (₹)
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={formData.price ?? ""}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, price: e.target.value }))
            }
            placeholder="e.g., 40"
            className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-medium text-gray-700">
            Pricing Unit
          </label>
          <select
            value={formData.pricingUnit || "per_piece"}
            onChange={(e) =>
              setFormData((prev) => ({ ...prev, pricingUnit: e.target.value }))
            }
            className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            {LAUNDRY_PRICING_UNIT_OPTIONS.map((unit) => (
              <option key={unit.value} value={unit.value}>
                {unit.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-gray-700">
          Turnaround Time (optional)
        </label>
        <input
          type="text"
          value={formData.turnaroundTime || ""}
          onChange={(e) =>
            setFormData((prev) => ({ ...prev, turnaroundTime: e.target.value }))
          }
          placeholder="e.g., 24 hrs, Same day"
          className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-gray-700">
          Description
        </label>
        <textarea
          rows={2}
          value={formData.description || ""}
          onChange={(e) =>
            setFormData((prev) => ({ ...prev, description: e.target.value }))
          }
          placeholder="Describe what this laundry category covers..."
          className="w-full px-3 py-2 rounded-lg border border-gray-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
        />
      </div>
    </div>
  );
};

export default LaundryCategoryFields;
