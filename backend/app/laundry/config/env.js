/**
 * Laundry OTPs follow the main app's OTP settings (app/modules/otp/otp.service.js):
 * USE_MOCK_OTP=true gives the fixed code 1234 and sends no SMS; USE_REAL_SMS=true sends
 * a real code through SMS India Hub; with neither, mock outside production. Mock is
 * never used in production.
 */
const isTrue = (value) => value === 'true' || value === '1';

const isOtpDemoMode = () => {
  if (process.env.NODE_ENV === 'production') return false;
  if (isTrue(process.env.USE_MOCK_OTP)) return true;
  if (isTrue(process.env.USE_REAL_SMS)) return false;
  return true;
};

const DEMO_OTP = '1234';

export { isOtpDemoMode, DEMO_OTP };
