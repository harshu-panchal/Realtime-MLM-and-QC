import express from 'express';
import { getStatus, createOrder, verifyPayment, payFromWallet } from '../../services/subscription.js';

const router = express.Router();

router.get('/status', async (req, res) => {
  res.json(await getStatus(req.customer));
});

router.post('/order', async (req, res) => {
  res.json(await createOrder(req.customer));
});

router.post('/verify', async (req, res) => {
  res.json(await verifyPayment(req.customer, req.body));
});

router.post('/wallet-pay', async (req, res) => {
  res.json(await payFromWallet(req.customer));
});

export default router;
