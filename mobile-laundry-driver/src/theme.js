/**
 * Every visual token of the app, taken from the web's laundry-driver styles
 * (styles/index.css `.driver-app` variables and pages.css). Screens use only these values.
 */
export const colors = {
  blue: '#0a55f0',
  blueDark: '#0433c2',
  blueLight: '#4a86ff',
  blueSoft: '#e8f0ff',
  blueText: '#12408f',
  routeBlue: '#1750d6',
  ink: '#101012',
  muted: '#7c7f87',
  subtle: '#62656d',
  fill: '#f4f4f6',
  fillStrong: '#ececee',
  border: '#e3e3e7',
  cardBorder: '#ececef',
  surface: '#ffffff',
  white: '#ffffff',
  green: '#0b6b52',
  successBg: '#def5ec',
  successInk: '#0b5a47',
  liveBg: '#e3f4ec',
  liveInk: '#0b5c44',
  etaGreen: '#0b6650',
  amberBg: '#fdf0d3',
  amberInk: '#7a4d05',
  error: '#c62828',
  errorBg: '#fde8e8',
  errorInk: '#a11d1d',
  errorLine: '#e9a3a3',
  lateInk: '#b42318',
  badgeRed: '#e5383b',
  disabledText: '#b0b2ba',
  onlineOn: '#2fd39a',
  customer: '#e8590c',
  shop: '#101012',
  mapBg: '#eef1f6',
  appBg: '#e6e8ee',
  noteBg: '#fff7ed',
  noteLine: '#fed7aa',
  noteInk: '#9a3412',
  backdrop: 'rgba(15, 27, 51, 0.45)',
  captureBg: '#17181c',
};

/** --hero: linear-gradient(150deg, #0433c2 0%, #0a55f0 60%, #2f7bff 100%) */
export const heroGradient = {
  colors: ['#0433c2', '#0a55f0', '#2f7bff'],
  locations: [0, 0.6, 1],
  start: { x: 0.25, y: 0 },
  end: { x: 0.75, y: 1 },
};

/** --hero-fade: the login hero, blue at the top fading to white. */
export const heroFadeGradient = {
  colors: ['#0433c2', '#0b55ee', '#5b9bff', '#cfe2ff', '#ffffff'],
  locations: [0, 0.32, 0.58, 0.82, 1],
  start: { x: 0.5, y: 0 },
  end: { x: 0.5, y: 1 },
};

/** .button--primary / --ink: linear-gradient(135deg, #26262b, ink 65%) */
export const inkGradient = {
  colors: ['#26262b', colors.ink],
  locations: [0, 0.65],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

/** .button--blue and the large avatar: linear-gradient(135deg, blue-dark, blue 70%, blue-light) */
export const blueGradient = {
  colors: [colors.blueDark, colors.blue, colors.blueLight],
  locations: [0, 0.7, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

export const avatarGradient = {
  colors: [colors.blueDark, colors.blueLight],
  locations: [0, 1],
  start: { x: 0, y: 0 },
  end: { x: 1, y: 1 },
};

export const shadows = {
  app: '0px 0px 40px rgba(16, 16, 18, 0.08)',
  blueButton: '0px 10px 22px -6px rgba(10, 85, 240, 0.38)',
  avatar: '0px 8px 18px -4px rgba(10, 85, 240, 0.32)',
  statCard: '0px 14px 30px rgba(2, 24, 100, 0.22)',
  tabbar: '0px 6px 18px rgba(16, 16, 18, 0.10)',
  bubble: '0px 4px 14px rgba(10, 85, 240, 0.18)',
  offer: '0px -8px 24px rgba(15, 27, 51, 0.14)',
  toast: '0px 8px 24px rgba(15, 27, 51, 0.25)',
  knob: '0px 2px 6px rgba(2, 24, 100, 0.30)',
  recentre: '0px 4px 12px rgba(15, 27, 51, 0.25)',
  pill: '0px 1px 2px rgba(16, 16, 18, 0.08)',
};

export const radius = {
  base: 18,
  card: 22,
  hero: 32,
  sheet: 28,
  pill: 999,
};

/** The web caps the app at 420 px and pads screens 20 px. */
export const layout = {
  maxWidth: 420,
  pad: 20,
};
