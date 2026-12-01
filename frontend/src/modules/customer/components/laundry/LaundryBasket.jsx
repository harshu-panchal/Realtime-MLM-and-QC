import React from "react";

// Folded-laundry basket illustration for the pickup card.
const LaundryBasket = ({ className }) => (
  <svg viewBox="0 0 96 96" className={className} aria-hidden="true">
    <ellipse cx="48" cy="86" rx="32" ry="5" fill="#e2e8f0" />
    {/* clothes */}
    <ellipse cx="46" cy="22" rx="20" ry="10" fill="#60a5fa" />
    <ellipse cx="38" cy="32" rx="22" ry="10" fill="#2563eb" />
    <ellipse cx="52" cy="40" rx="26" ry="10" fill="#3b82f6" />
    <path d="M30 22c8 5 22 6 32 1" stroke="#bfdbfe" strokeWidth="2.5" fill="none" strokeLinecap="round" />
    {/* basket */}
    <path d="M17 42h62l-7 38a6 6 0 0 1-6 5H30a6 6 0 0 1-6-5z" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1.5" />
    <rect x="13" y="39" width="70" height="8" rx="4" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.5" />
    {[30, 39, 48].map((x) => (
      <rect key={x} x={x - 2} y="54" width="4" height="22" rx="2" fill="#cbd5e1" />
    ))}
    {/* folded towel over the rim */}
    <rect x="54" y="42" width="20" height="30" rx="5" fill="#1d4ed8" />
    <path d="M58 50h12M58 63h12" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export default LaundryBasket;
