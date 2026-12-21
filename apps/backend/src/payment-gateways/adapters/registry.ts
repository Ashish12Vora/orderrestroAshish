import type { PaymentGatewayAdapter } from './adapter';
import { cashfreeAdapter } from './cashfree.adapter';
import { mpesaAdapter } from './mpesa.adapter';
import { mercadoPagoAdapter } from './mercadopago.adapter';
import { iyzicoAdapter } from './iyzico.adapter';
import { komojuAdapter } from './komoju.adapter';
import { midtransAdapter } from './midtrans.adapter';
import { mollieAdapter } from './mollie.adapter';
import { moyasarAdapter } from './moyasar.adapter';
import { openPixAdapter } from './openpix.adapter';
import { razorpayAdapter } from './razorpay.adapter';
import { squareAdapter } from './square.adapter';
import { stripeAdapter } from './stripe.adapter';
import { stripeTerminalAdapter } from './stripe-terminal.adapter';
import { xenditAdapter } from './xendit.adapter';
import { yookassaAdapter } from './yookassa.adapter';

// Add an adapter here and name it in catalog-data.ts. Nothing else changes.
const ADAPTERS: PaymentGatewayAdapter[] = [
  razorpayAdapter,
  stripeAdapter,
  stripeTerminalAdapter,
  cashfreeAdapter,
  mpesaAdapter,
  mercadoPagoAdapter,
  openPixAdapter,
  mollieAdapter,
  moyasarAdapter,
  iyzicoAdapter,
  midtransAdapter,
  xenditAdapter,
  squareAdapter,
  yookassaAdapter,
  komojuAdapter,
];
const BY_KEY = new Map(ADAPTERS.map((a) => [a.key, a]));

export const getAdapter = (key: string | null | undefined) =>
  key ? (BY_KEY.get(key) ?? null) : null;
export const listAdapters = () => ADAPTERS;
