/**
 * Admins and customers sign in to the main API. Its laundry gateway
 * (app/routes/laundryGatewayRoutes.js) checks that login and then sets
 * req.laundryGateway before handing the request to these routes:
 *
 *   { role: 'admin', email }
 *   { role: 'customer', phone, name, referralCode }
 *
 * Only server code can set it; nothing a client sends is trusted for this.
 */
const fromMainApi = (req, role) => (req.laundryGateway?.role === role ? req.laundryGateway : null);

/** True when the main API signed this request in for someone with this role. */
const isFromMainApi = (req, role) => Boolean(fromMainApi(req, role));

export { fromMainApi, isFromMainApi };
