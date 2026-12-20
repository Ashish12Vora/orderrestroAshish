import { ForbiddenException } from '@nestjs/common';
import type { BillPreviewDto, SessionUser } from '@nodedr-restaurant/types';

// Shared by the REST controller and the MCP tools so an AI agent can never
// discount a bill by a route a cashier could not.

// Typing a discount or coupon onto a bill needs discounts.apply, whether it is
// being previewed, printed or charged.
export function assertMayAdjust(user: SessionUser, adj: BillPreviewDto) {
  if (
    ((adj.discountPercent ?? 0) > 0 ||
      (adj.discountFlat ?? 0) > 0 ||
      !!adj.couponCode) &&
    !user.permissions.includes('discounts.apply')
  ) {
    throw new ForbiddenException(
      'Missing permission to apply a discount at checkout',
    );
  }
}

// Owners and administrators are never capped; other roles need the explicit
// discounts.unlimited grant (roles saved before it existed do not have it).
export function mayExceedDiscountCap(user: SessionUser): boolean {
  return (
    user.roleName === 'OWNER' ||
    user.roleName === 'ADMINISTRATOR' ||
    user.permissions.includes('discounts.unlimited')
  );
}
