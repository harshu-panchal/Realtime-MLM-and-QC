import React from "react";

const DriverTruckIllustration = ({ className = "w-44 h-32" }) => (
  <svg viewBox="0 0 220 150" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="drvBox" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="100%" stopColor="#e2e8f0" />
      </linearGradient>
      <linearGradient id="drvCab" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#60a5fa" />
        <stop offset="100%" stopColor="#1d4ed8" />
      </linearGradient>
      <linearGradient id="drvBadge" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#3b82f6" />
        <stop offset="100%" stopColor="#1d4ed8" />
      </linearGradient>
    </defs>

    {/* ground shadow */}
    <ellipse cx="118" cy="128" rx="68" ry="8" fill="#cbd5e1" opacity="0.45" />

    {/* speed lines */}
    <rect x="24" y="48" width="24" height="5" rx="2.5" fill="#93c5fd" opacity="0.7" />
    <rect x="14" y="64" width="32" height="5" rx="2.5" fill="#bfdbfe" opacity="0.7" />
    <rect x="30" y="80" width="18" height="5" rx="2.5" fill="#93c5fd" opacity="0.7" />

    {/* cargo body */}
    <rect x="52" y="34" width="84" height="68" rx="12" fill="url(#drvBox)" />
    {/* folded laundry badge on side */}
    <circle cx="94" cy="67" r="20" fill="url(#drvBadge)" />
    <rect x="85" y="57" width="18" height="4.5" rx="2.25" fill="#ffffff" />
    <rect x="82" y="64.5" width="24" height="5" rx="2.5" fill="#ffffff" />
    <rect x="80" y="72.5" width="28" height="5" rx="2.5" fill="#ffffff" />

    {/* cabin */}
    <path
      d="M136 52h26c6 0 11 4 14 10l9 18c2 4 3 8 3 13v9c0 4-3 7-7 7h-45V52z"
      fill="url(#drvCab)"
    />
    {/* windshield */}
    <path
      d="M144 60h17c3.5 0 6.5 2 8 5.2l5 10.8h-30V60z"
      fill="#eff6ff"
    />
    {/* headlight */}
    <rect x="177" y="88" width="8" height="6" rx="3" fill="#fde047" />

    {/* lower blue bumper bar */}
    <rect x="46" y="96" width="144" height="10" rx="5" fill="#2563eb" />

    {/* sparkle */}
    <path
      d="M174 20l2.5 7.5L184 30l-7.5 2.5L174 40l-2.5-7.5L164 30l7.5-2.5z"
      fill="#ffffff"
      opacity="0.9"
    />

    {/* rear wheel */}
    <circle cx="80" cy="112" r="14" fill="#1e293b" />
    <circle cx="80" cy="112" r="7" fill="#cbd5e1" />
    <path d="M75 107l10 10M85 107l-10 10" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />

    {/* front wheel */}
    <circle cx="158" cy="112" r="14" fill="#1e293b" />
    <circle cx="158" cy="112" r="7" fill="#cbd5e1" />
    <path d="M153 107l10 10M163 107l-10 10" stroke="#64748b" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export default DriverTruckIllustration;
