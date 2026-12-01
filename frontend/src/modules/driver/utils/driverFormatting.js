export const DRIVER_VEHICLE_OPTIONS = [
  { value: "two_wheeler", label: "Two wheeler" },
  { value: "three_wheeler", label: "Three wheeler" },
  { value: "four_wheeler", label: "Four wheeler" },
  { value: "van", label: "Delivery van" },
  { value: "scooter", label: "Scooter" },
  { value: "bike", label: "Bike" },
  { value: "cycle", label: "Cycle" },
];

export const DRIVER_DOC_ITEMS = [
  { key: "selfie", checkKey: "selfie", label: "Driver Selfie / Photo", required: true },
  { key: "aadharFront", checkKey: "aadhar", label: "Aadhaar Card (Front)", required: true },
  { key: "aadharBack", checkKey: "aadhar", label: "Aadhaar Card (Back)", required: false },
  { key: "panCard", checkKey: "pan", label: "PAN Card", required: true },
  { key: "drivingLicense", checkKey: "drivingLicense", label: "Driving License", required: true },
  { key: "vehicleRc", checkKey: "vehicleRc", label: "Vehicle RC", required: false },
];

export function formatDriverVehicleType(value) {
  return (
    DRIVER_VEHICLE_OPTIONS.find((opt) => opt.value === value)?.label ||
    (value ? String(value).replace(/_/g, " ") : "Two wheeler")
  );
}

export function formatDriverPhoneDisplay(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  const ten = digits.length >= 10 ? digits.slice(-10) : digits;
  if (ten.length === 10) {
    return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  }
  return phone ? `+91 ${phone}` : "+91 —";
}

export function formatInr(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function getVerificationStatusMeta(status) {
  switch (status) {
    case "approved":
      return {
        label: "Verified",
        subtitle: "You are verified",
        badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
        bannerClass: "bg-emerald-50 border-emerald-200 text-emerald-800",
      };
    case "pending":
      return {
        label: "Pending Review",
        subtitle: "Documents under admin review",
        badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
        bannerClass: "bg-amber-50 border-amber-200 text-amber-900",
      };
    case "rejected":
      return {
        label: "Rejected",
        subtitle: "Action required — re-upload documents",
        badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
        bannerClass: "bg-rose-50 border-rose-200 text-rose-900",
      };
    case "suspended":
      return {
        label: "Suspended",
        subtitle: "Account suspended by admin",
        badgeClass: "bg-rose-100 text-rose-800 border-rose-300",
        bannerClass: "bg-rose-50 border-rose-200 text-rose-900",
      };
    case "incomplete":
    default:
      return {
        label: "Incomplete",
        subtitle: "Submit documents to get verified",
        badgeClass: "bg-blue-50 text-[#0b4fe8] border-blue-200",
        bannerClass: "bg-blue-50 border-blue-200 text-blue-900",
      };
  }
}
