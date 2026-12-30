/**
 * Privacy policy of the Realtime Laundry Driver app. The web app
 * (frontend/src/modules/laundry-driver/utils/privacyPolicy.js) shows the same text: change both together.
 */
export const DRIVER_PRIVACY_UPDATED = '30 December 2026'

export const DRIVER_PRIVACY_INTRO =
  'This Privacy Policy explains what information Realtime Laundry collects from delivery partners ("you", "driver") who use the Realtime Laundry Driver app and website, how we use it, who we share it with and the choices you have. By registering or using the driver app, you agree to this policy.'

export const DRIVER_PRIVACY_SECTIONS = [
  {
    title: '1. Information we collect',
    text: 'We collect only what is needed to verify you and run pickups and deliveries:',
    points: [
      'Account details: your full name, mobile number and the password you set (stored only in encrypted, hashed form; we can never read it).',
      'Personal details: date of birth, home address, city, pincode and an emergency contact number.',
      'Verification documents: a selfie photo, identity proof (Aadhaar, PAN, Voter ID or passport) with its number, driving licence (both sides and expiry date) and vehicle registration (RC).',
      'Vehicle details: vehicle type and number plate.',
      'Location: your GPS location while you are online or on a job (see section 5).',
      'Trip and job data: pickups and deliveries you accept, their status, codes, photos you take, timings, distance and history.',
      'Earnings and payments: trip earnings, incentives, cash collected, remittances, payout requests, onboarding deposit details and the payment details you add to receive payouts.',
      'Device data: a notification token for job alerts, and basic technical data (app version, device type, error logs) to keep the app working.',
    ],
  },
  {
    title: '2. How we use your information',
    points: [
      'To create and secure your driver account and keep you signed in.',
      'To verify your identity, licence and vehicle before you can take jobs.',
      'To offer you nearby pickup and delivery jobs and send you job alerts.',
      'To guide you to the shop and customer, and to show live trip progress.',
      'To calculate your earnings, incentives and cash dues, and to pay you.',
      'To give support, handle disputes, keep customers and drivers safe, and prevent fraud or misuse.',
      'To meet legal, tax and accounting duties.',
    ],
  },
  {
    title: '3. Customer and shop information you receive',
    text: "For a job you accept, you can see the customer's and the shop's name, phone number, address and location. You may use this only to complete that job. You must not save, share, sell or use these details for any other purpose, or contact customers after the job is done.",
  },
  {
    title: '4. Who we share your information with',
    text: 'We do not sell your personal information. We share it only when needed:',
    points: [
      'Customers and laundry shops of your job: your name, phone number, vehicle details and live location during that job.',
      'Laundry shops you link with: your name, phone number and job history with that shop.',
      'Service providers: SMS/OTP, push notification, maps, cloud hosting and payment partners who work for us under confidentiality.',
      'Government or legal authorities: when required by law, court order, police request or to protect the safety of users and the public.',
    ],
  },
  {
    title: '5. Location',
    text: 'The app uses your GPS location to find jobs near you, show you the route, and share your live position with the customer and shop while a job is in progress. Your location is sent about every 15 seconds only while the app is open and you are online or on a job. It pauses when the app is in the background or closed. You can turn location off in your phone settings, but then you cannot take jobs.',
  },
  {
    title: '6. Your documents and selfie',
    text: 'Your documents and selfie are used only to verify you. They are visible only to you and authorised Realtime Laundry admins, are never shown to customers or shops, and are served only after a secure login check.',
  },
  {
    title: '7. Device permissions',
    points: [
      'Location: to find jobs, navigate and share live trip progress.',
      'Camera, photos and files: only when you take a selfie, upload a document or add a job photo.',
      'Notifications: to alert you about new jobs and updates. You can turn them off in your phone settings.',
      'Phone: only when you tap to call a customer, shop or the helpline.',
    ],
  },
  {
    title: '8. Data security',
    text: 'We protect your data with encrypted connections (HTTPS), hashed passwords, secure login sessions and restricted admin access. No system is 100% secure, so please keep your password private and log out on shared devices.',
  },
  {
    title: '9. How long we keep your data',
    text: 'We keep your account, verification and trip data while your account is active. Trip, earnings and payment records may be kept longer where tax, accounting, safety or legal rules require it. When you close your account, we delete or anonymise data we no longer need.',
  },
  {
    title: '10. Your rights and choices',
    points: [
      'View your details and verification status from your Profile, and update documents when asked.',
      'Go offline anytime to stop receiving jobs and stop location sharing.',
      'Ask us for a copy of your data, to correct it, or to delete your account by contacting us.',
    ],
  },
  {
    title: "11. Children's privacy",
    text: 'The driver app is only for adults aged 18 years or above who hold a valid driving licence. We do not knowingly collect data from children.',
  },
  {
    title: '12. Changes to this policy',
    text: 'We may update this policy from time to time. The "Last updated" date shows the latest version. If a change is important, we will tell you in the app.',
  },
  {
    title: '13. Contact us',
    text: 'For any question, complaint or data request about your privacy, contact us at:',
    points: ['Address: Chandkhed, Maharashtra', 'Phone: 93261 46929', 'Email: gauravdeshmukh050798@gmail.com'],
  },
]
