const ICONS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7.5" height="9" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="5" rx="2" />
      <rect x="13.5" y="12" width="7.5" height="9" rx="2" />
      <rect x="3" y="16" width="7.5" height="5" rx="2" />
    </>
  ),
  orders: (
    <>
      <path d="M5.5 3h13v18l-2.2-1.4-2.1 1.4-2.2-1.4-2.2 1.4-2.1-1.4L5.5 21z" />
      <path d="M9 8h6M9 12h6" />
    </>
  ),
  customers: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6" />
      <path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500c2.100.8 3.500 2.800 3.500 5.500" />
    </>
  ),
  drivers: (
    <>
      <path d="M3 6.500h11v10H3zM14 10h3.800l3.200 3.500v3h-7" />
      <circle cx="7" cy="17.500" r="2" />
      <circle cx="17" cy="17.500" r="2" />
    </>
  ),
  zones: (
    <>
      <path d="M4 6l6-2.5 8 3.500 2 9.500-9 4-7-4.500z" />
      <circle cx="12" cy="11.500" r="2" />
    </>
  ),
  live: (
    <>
      <path d="M12 21s6.500-5.800 6.500-11a6.500 6.500 0 0 0-13 0c0 5.200 6.500 11 6.500 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  services: (
    <>
      <path d="M3 12V4.500A1.500 1.500 0 0 1 4.500 3H12l9 9-9 9z" />
      <circle cx="8" cy="8" r="1.5" />
    </>
  ),
  banners: (
    <>
      <rect x="3" y="4.500" width="18" height="15" rx="3" />
      <circle cx="8.500" cy="9.500" r="1.5" />
      <path d="M4 17l5-4.500 4 3.500 3-2.500 4.500 4" />
    </>
  ),
  referrals: (
    <>
      <circle cx="12" cy="5" r="2.5" />
      <circle cx="5.500" cy="18.500" r="2.5" />
      <circle cx="18.500" cy="18.500" r="2.5" />
      <path d="M12 7.500V12M5.500 16v-4h13v4" />
    </>
  ),
  finance: (
    <>
      <rect x="3" y="6" width="18" height="14" rx="3" />
      <path d="M6 6l9.500-2.500a1.500 1.500 0 0 1 1.900 1.400V6M16 13h.01" />
    </>
  ),
  billing: (
    <>
      <path d="M19 5L5 19" />
      <circle cx="7.500" cy="7.500" r="2.5" />
      <circle cx="16.500" cy="16.500" r="2.5" />
    </>
  ),
  offers: (
    <>
      <path d="M20.5 13.4l-7.1 7.1a2 2 0 0 1-2.8 0L3 13V4a1 1 0 0 1 1-1h9l7.5 7.6a2 2 0 0 1 0 2.8z" />
      <circle cx="7.5" cy="7.5" r="1.5" />
    </>
  ),
  reports: <path d="M4 20.500h16M7 17v-5M12 17V4.500M17 17V9" />,
  support: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M15 3v4h4M9 12h6M9 16h6" />
    </>
  ),
  rupee: <path d="M7 4.500h10M7 9h10M7 4.500h3a4.500 4.500 0 0 1 0 9H7l7.500 6.500" />,
  refund: <path d="M4 9.500h11a5 5 0 0 1 0 10h-4M4 9.500l4.500-4.500M4 9.500L8.500 14" />,
  logout: <path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8M10 12h11M17 8l4 4-4 4" />,
}

export default function Icon({ name, size = 20, strokeWidth = 1.9 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  )
}
