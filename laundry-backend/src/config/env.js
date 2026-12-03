/**
 * Demo mode uses a fixed OTP and sends no SMS. It is on unless OTP_DEMO_MODE is
 * "false", and is always off in production.
 */
const isOtpDemoMode = () =>
  process.env.OTP_DEMO_MODE !== 'false' && process.env.NODE_ENV !== 'production';

const DEMO_OTP = '1234';

module.exports = { isOtpDemoMode, DEMO_OTP };
