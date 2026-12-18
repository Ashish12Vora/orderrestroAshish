import { PublicMenuController } from './public-menu.controller';

function throttleOf(method: string): { limit: unknown; ttl: unknown } {
  const handler = Object.getOwnPropertyDescriptor(
    PublicMenuController.prototype,
    method,
  )?.value as object;
  return {
    limit: Reflect.getMetadata('THROTTLER:LIMITdefault', handler),
    ttl: Reflect.getMetadata('THROTTLER:TTLdefault', handler),
  };
}

describe('PublicMenuController throttling', () => {
  it.each([
    ['getMenu', { limit: 60, ttl: 60_000 }],
    ['sessionState', { limit: 60, ttl: 60_000 }],
    ['getStatus', { limit: 60, ttl: 60_000 }],
    ['createOrder', { limit: 10, ttl: 60_000 }],
  ])('%s is rate limited', (method, expected) => {
    expect(throttleOf(method)).toEqual(expected);
  });
});
