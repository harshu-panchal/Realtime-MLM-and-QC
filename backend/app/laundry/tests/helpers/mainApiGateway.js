/**
 * Stands in for the main API's laundry gateway (app/routes/laundryGatewayRoutes.js)
 * in tests: a request carrying the test key in x-gateway-key is signed in as an
 * admin, as the gateway does after checking a real admin login.
 */
export function mainApiGateway(req, _res, next) {
  const key = process.env.ADMIN_GATEWAY_KEY;
  if (key && req.get('x-gateway-key') === key && req.get('x-gateway-role') === 'admin') {
    req.laundryGateway = { role: 'admin', email: req.get('x-admin-email') };
  }
  next();
}
