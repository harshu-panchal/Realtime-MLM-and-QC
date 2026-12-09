// Pure-function checks for the seller commission formula: no database needed.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { orderEarning } = require('../services/shopEarnings');

const order = (overrides) => ({
  subtotal: 500,
  refunded: 0,
  pickupFee: 70,
  deliveryFee: 70,
  shopCash: 0,
  shop: { commissionRate: 10, commissionGstRate: 0 },
  ...overrides,
});

describe('Seller commission by driver type', () => {
  it('excludes both leg fees when independent drivers handled them', () => {
    const e = orderEarning(
      order({ assignment: { driverType: 'independent' }, returnAssignment: { driverType: 'independent' } }),
    );
    assert.equal(e.gross, 500);
    assert.equal(e.commission, 50);
    assert.equal(e.net, 450);
  });

  it('includes both leg fees when the seller’s own drivers handled them', () => {
    const e = orderEarning(order({ assignment: { driverType: 'personal' }, returnAssignment: { driverType: 'personal' } }));
    assert.equal(e.gross, 640);
    assert.equal(e.commission, 64);
    assert.equal(e.net, 576);
  });

  it('mixes a personal pickup with an independent delivery', () => {
    const e = orderEarning(order({ assignment: { driverType: 'personal' }, returnAssignment: { driverType: 'independent' } }));
    assert.equal(e.gross, 570); // 500 + pickup fee only
    assert.equal(e.commission, 57);
  });

  it('mixes an independent pickup with a personal delivery', () => {
    const e = orderEarning(order({ assignment: { driverType: 'independent' }, returnAssignment: { driverType: 'personal' } }));
    assert.equal(e.gross, 570); // 500 + delivery fee only
    assert.equal(e.commission, 57);
  });

  it('matches the old subtotal-only formula when there is no driver-type data at all', () => {
    const e = orderEarning(order({ pickupFee: 70, deliveryFee: 70 }));
    assert.equal(e.gross, 500);
  });
});
