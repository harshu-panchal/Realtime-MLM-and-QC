/**
 * Every visual token of the app, taken from the web's seller.css (.laundry-seller variables).
 * Screens use only these values.
 */
export const colors = {
  blue: '#0a55f0',
  blueDark: '#0433c2',
  blueLight: '#4a86ff',
  blueSoft: '#eef3ff',
  blueSoftStrong: '#dde9ff',
  ink: '#0d0f14',
  inkSoft: '#3f434d',
  muted: '#6b7280',
  mutedSoft: '#9aa1ad',
  line: '#e7e9ef',
  field: '#f2f4f9',
  surface: '#ffffff',
  green: '#0b8a66',
  greenText: '#0b5a47',
  greenSoft: '#e3f6ee',
  amber: '#a9690f',
  amberSoft: '#fff3df',
  red: '#c0362c',
  redSoft: '#fdecea',
  violet: '#7c5cff',
  violetText: '#5b31c2',
  violetSoft: '#f2ecff',
  page: '#eef1f8',
  badgeRed: '#e5383b',
  grey: '#52607d',
  greySoft: '#eceef3',
  track: '#e6e9f0',
  switchOff: '#d5d9e2',
  stepIdle: '#dfe3ec',
  chipLine: '#dfe3ec',
  ghostLine: '#dadde5',
  white: '#ffffff',
};

/** CSS linear-gradient(150deg, …) of the top bar, auth hero and earnings hero. */
export const heroGradient = {
  colors: ['#042ea8', '#0a55f0', '#3f82ff'],
  locations: [0, 0.55, 1],
  start: { x: 0.25, y: 0 },
  end: { x: 0.75, y: 1 },
};

/** CSS linear-gradient(135deg, blue-dark, blue 70%, blue-light) of primary buttons. */
export const primaryGradient = {
  colors: [colors.blueDark, colors.blue, colors.blueLight],
  locations: [0, 0.7, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

export const dangerGradient = {
  colors: ['#8f251d', colors.red],
  locations: [0, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

export const shadows = {
  xs: '0px 1px 2px rgba(16, 24, 40, 0.06)',
  sm: '0px 1px 2px rgba(16, 24, 40, 0.04), 0px 6px 14px -4px rgba(16, 24, 40, 0.10)',
  md: '0px 2px 4px rgba(16, 24, 40, 0.04), 0px 14px 30px -10px rgba(16, 24, 40, 0.16)',
  lg: '0px 10px 20px -6px rgba(16, 24, 40, 0.12), 0px 28px 54px -18px rgba(16, 24, 40, 0.20)',
  brand: '0px 10px 22px -6px rgba(10, 85, 240, 0.38)',
  newCard: `inset 0px 3px 0px ${colors.blue}, 0px 1px 2px rgba(16, 24, 40, 0.04), 0px 6px 14px -4px rgba(16, 24, 40, 0.10)`,
  scheduledCard: `inset 0px 3px 0px ${colors.violet}, 0px 1px 2px rgba(16, 24, 40, 0.04), 0px 6px 14px -4px rgba(16, 24, 40, 0.10)`,
  sheet: '0px -20px 50px rgba(16, 16, 18, 0.18)',
  authSheet: '0px -16px 32px rgba(16, 16, 18, 0.06)',
  focus: '0px 0px 0px 4px rgba(10, 85, 240, 0.10)',
};

export const radius = {
  sm: 8,
  md: 10,
  field: 12,
  lg: 14,
  card: 18,
  nav: 20,
  hero: 22,
  sheet: 24,
  auth: 28,
  pill: 999,
};

/** Type scale. Line heights follow the web's 1.5 body line height unless the CSS set one. */
export const type = {
  body: { fontSize: 16, lineHeight: 24 },
  h1: { fontSize: 22, lineHeight: 27.5, fontWeight: '800', letterSpacing: -0.44 },
  h2: { fontSize: 16, lineHeight: 24, fontWeight: '700', letterSpacing: -0.16 },
  muted: { fontSize: 13, lineHeight: 19.5 },
  label: { fontSize: 13, lineHeight: 19.5, fontWeight: '600' },
  small: { fontSize: 12, lineHeight: 18 },
  tiny: { fontSize: 11, lineHeight: 16.5 },
};

/** The web caps content at 560 px and pads it 16 px with 14 px between blocks. */
export const layout = {
  maxWidth: 560,
  pagePadding: 16,
  gap: 14,
  navSpace: 104,
};
