import { WebhookOrderProvider } from './webhook-order.provider';
import type { IntegrationProvider } from './provider';

const NOTE =
  'Zomato and Swiggy do not offer a public order API. They deliver orders through the merchant webhook / an aggregator (UrbanPiper, Petpooja, Dotpe and similar) that your restaurant has an account with. Point it at the webhook URL below and sign requests with the secret.';

const US_NOTE =
  'DoorDash, Uber Eats and Grubhub send marketplace orders to your POS through their own partner programs, not to a restaurant-owned API. Use an order-management partner you already have an account with (Otter, Deliverect, ItsaCheckmate, Olo and similar), or the marketplace tablet-to-POS integration approved for your account, and point its order webhook at the URL below. Sign requests with the secret.';

const PROVIDERS: IntegrationProvider[] = [
  new WebhookOrderProvider(
    'zomato',
    'Zomato',
    'Receive Zomato orders as online orders needing acceptance - via your merchant webhook or an aggregator.',
    NOTE,
    'zomato',
    'Zomato restaurant ID (optional)',
    ['IN'],
  ),
  new WebhookOrderProvider(
    'swiggy',
    'Swiggy',
    'Receive Swiggy orders as online orders needing acceptance - via your merchant webhook or an aggregator.',
    NOTE,
    'swiggy',
    'Swiggy outlet ID (optional)',
    ['IN'],
  ),
  new WebhookOrderProvider(
    'doordash',
    'DoorDash',
    'Receive DoorDash marketplace orders as online orders needing acceptance - through your order-management partner or the DoorDash POS integration.',
    US_NOTE,
    'doordash',
    'DoorDash store ID (optional)',
    ['US'],
  ),
  new WebhookOrderProvider(
    'ubereats',
    'Uber Eats',
    'Receive Uber Eats orders as online orders needing acceptance - through your order-management partner or the Uber Eats POS integration.',
    US_NOTE,
    'ubereats',
    'Uber Eats store ID (optional)',
    ['US'],
  ),
  new WebhookOrderProvider(
    'grubhub',
    'Grubhub',
    'Receive Grubhub orders as online orders needing acceptance - through your order-management partner or the Grubhub POS integration.',
    US_NOTE,
    'grubhub',
    'Grubhub restaurant ID (optional)',
    ['US'],
  ),
  new WebhookOrderProvider(
    'us-order-hub',
    'Order hub (Otter, Deliverect, ItsaCheckmate, Olo)',
    'One webhook for any US order-management hub that forwards DoorDash, Uber Eats, Grubhub and other delivery orders.',
    US_NOTE,
    'orderhub',
    undefined,
    ['US'],
  ),
  new WebhookOrderProvider(
    'aggregator',
    'Aggregator (UrbanPiper, Petpooja, other)',
    'One webhook for any aggregator or channel manager that forwards Zomato, Swiggy and other delivery orders.',
    NOTE,
    'aggregator',
  ),
];

const BY_KEY = new Map(PROVIDERS.map((p) => [p.key, p]));

export const listProviders = () => PROVIDERS;
export const getProvider = (key: string) => BY_KEY.get(key);

/** The externalSource written on orders that arrive through a provider. */
export const sourceOf = (provider: IntegrationProvider): string =>
  provider instanceof WebhookOrderProvider ? provider.source : provider.key;

/** True when the provider declared support for an optional operation. */
export function supports(
  provider: IntegrationProvider,
  op: keyof IntegrationProvider['capabilities'],
): boolean {
  return provider.capabilities[op] === true;
}
