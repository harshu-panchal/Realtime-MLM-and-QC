import { customerApi } from '../services/customerApi';

// Signup step 2 (add money) is compulsory: until a deposit request is submitted,
// the customer stays on this step, also after closing the app or logging in again.
const PENDING_KEY = 'customer_signup_add_money_pending';

// Customers registered before this date are not asked on login.
const REQUIRED_FROM = new Date('2026-12-18T00:00:00+05:30');

export const SIGNUP_MIN_DEPOSIT = 100;

export const isAddMoneyPending = () => {
    try { return localStorage.getItem(PENDING_KEY) === '1'; } catch { return false; }
};

export const setAddMoneyPending = (pending) => {
    try {
        if (pending) localStorage.setItem(PENDING_KEY, '1');
        else localStorage.removeItem(PENDING_KEY);
    } catch { /* storage unavailable */ }
};

/** True when a deposit request is waiting for admin or already credited (rejected ones don't count). */
export const hasDepositRequest = async () => {
    const res = await customerApi.getWalletDeposits({ limit: 50 });
    return (res?.data?.result?.items || []).some((d) => d.status !== 'REJECTED');
};

export const needsAddMoney = async (customer, { isSignup }) => {
    if (customer?.weeklySubscription?.paidAt) return false;
    const isNewCustomer = customer?.createdAt && new Date(customer.createdAt) >= REQUIRED_FROM;
    if (!isSignup && !isNewCustomer) return false;
    try {
        return !(await hasDepositRequest());
    } catch {
        return true;
    }
};
