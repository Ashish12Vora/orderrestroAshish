import { PublicMenuController } from './public-menu.controller';

describe('PublicMenuController throttling', () => {
  const controller = new PublicMenuController({} as never);

  it('getMenu is rate limited', () => {
    const expected = Reflect.getMetadata(
      'THROTTLER:LIMITdefault',
      PublicMenuController.prototype.getMenu,
    );
    expect(expected).toEqual({ limit: 60, ttl: 60_000 });
  });

  it('sessionState is rate limited', () => {
    const expected = Reflect.getMetadata(
      'THROTTLER:LIMITdefault',
      PublicMenuController.prototype.sessionState,
    );
    expect(expected).toEqual({ limit: 60, ttl: 60_000 });
  });

  it('getStatus is rate limited', () => {
    const expected = Reflect.getMetadata(
      'THROTTLER:LIMITdefault',
      PublicMenuController.prototype.getStatus,
    );
    expect(expected).toEqual({ limit: 60, ttl: 60_000 });
  });

  it('createOrder is rate limited tighter', () => {
    const expected = Reflect.getMetadata(
      'THROTTLER:LIMITdefault',
      PublicMenuController.prototype.createOrder,
    );
    expect(expected).toEqual({ limit: 10, ttl: 60_000 });
  });
});
