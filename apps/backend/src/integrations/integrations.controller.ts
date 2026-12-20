import {
  Delete,
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  createIntegrationOrderSchema,
  integrationRewardsLookupSchema,
  integrationCancelOrderSchema,
  integrationWebhookSchema,
  integrationMenuAvailabilitySchema,
  integrationOrderListQuerySchema,
  createIntegrationReservationSchema,
  integrationIdempotencyKeySchema,
} from '@nodedr-restaurant/types';
import { z } from 'zod';
import { CurrentIntegrationKey } from '../common/decorators/current-integration-key.decorator';
import { RequireScope } from '../common/decorators/require-scope.decorator';
import { IntegrationApiKeyGuard } from '../common/guards/integration-api-key.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { IntegrationKeyContext } from './integrations.service';
import { IntegrationsService } from './integrations.service';

// The public REST API an external website's own backend calls as a
// back end for OrderRestro — list locations, browse a location's menu,
// place an order, book a table, check status. Authenticated by
// Authorization: Bearer <integration api key>, never cookies — see
// docs/integrations-api.md for the full reference and IntegrationApiKeyGuard
// for the auth/scope model. Deliberately NOT behind CORS-any-origin: this
// is meant for server-to-server calls (the partner site's own backend),
// not embedding the raw key in browser JS.
@ApiTags('integrations')
@ApiBearerAuth('integration-key')
@UseGuards(IntegrationApiKeyGuard)
@Controller('v1/integrations')
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @ApiOperation({
    summary: 'Check this API key',
    description:
      'Returns the key name, its scopes, expiry and the locations it can use. Needs no scope, so a connector can verify its credentials before doing anything else.',
  })
  @Get('me')
  me(@CurrentIntegrationKey() key: IntegrationKeyContext) {
    return this.integrations.me(key);
  }

  @ApiOperation({
    summary: 'Event names a webhook can subscribe to',
  })
  @RequireScope('webhooks:manage')
  @Get('webhooks/events')
  webhookEvents() {
    return this.integrations.webhookEvents();
  }

  @ApiOperation({ summary: 'Webhooks this key created' })
  @RequireScope('webhooks:manage')
  @Get('webhooks')
  listWebhooks(@CurrentIntegrationKey() key: IntegrationKeyContext) {
    return this.integrations.listWebhooks(key);
  }

  @ApiOperation({
    summary: 'Subscribe a URL to order and booking events',
    description:
      'The URL must be https. Each delivery is signed (X-OrderRestro-Signature, HMAC-SHA256 of "<t>.<body>") with the secret returned here once. A location-scoped key only receives its own location. The subscription stops when the key is revoked.',
  })
  @ApiBody({ schema: z.toJSONSchema(integrationWebhookSchema) as never })
  @RequireScope('webhooks:manage')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('webhooks')
  @UsePipes(new ZodValidationPipe(integrationWebhookSchema))
  createWebhook(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Body() body: unknown,
  ) {
    return this.integrations.createWebhook(key, body as never);
  }

  @ApiOperation({ summary: 'Delete a webhook this key created' })
  @RequireScope('webhooks:manage')
  @Delete('webhooks/:id')
  deleteWebhook(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('id') id: string,
  ) {
    return this.integrations.deleteWebhook(key, id);
  }

  @ApiOperation({ summary: 'List the locations this key can use' })
  @RequireScope('locations:read')
  @Get('locations')
  listLocations(@CurrentIntegrationKey() key: IntegrationKeyContext) {
    return this.integrations.listLocations(key);
  }

  @ApiOperation({
    summary: 'Public menu with modifier groups and availability window',
  })
  @RequireScope('menu:read')
  @Get('locations/:branchId/menu')
  getMenu(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
  ) {
    return this.integrations.getMenu(key, branchId);
  }

  @RequireScope('menu:read')
  @Get('locations/:branchId/delivery-quote')
  deliveryQuote(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Query('pincode') pincode: string,
  ) {
    return this.integrations.deliveryQuote(key, branchId, pincode ?? '');
  }

  @ApiOperation({
    summary: 'Place a takeaway or delivery order',
    description:
      'Prices, tax and the delivery fee are calculated by the server; any amounts sent are ignored. Send an Idempotency-Key so a retry returns the original order instead of creating a second one.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: '8-64 characters of A-Z a-z 0-9 _ -',
  })
  @ApiBody({ schema: z.toJSONSchema(createIntegrationOrderSchema) as never })
  @RequireScope('orders:write')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('locations/:branchId/orders')
  @UsePipes(new ZodValidationPipe(createIntegrationOrderSchema))
  createOrder(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (idempotencyKey !== undefined) {
      const parsed = integrationIdempotencyKeySchema.safeParse(idempotencyKey);
      if (!parsed.success) {
        throw new BadRequestException(parsed.error.issues[0].message);
      }
    }
    return this.integrations.createOrder(
      key,
      branchId,
      body as never,
      idempotencyKey,
    );
  }

  @ApiOperation({
    summary: 'List the orders this key placed',
    description:
      'Newest first. Page with nextCursor; pass since to sync only what is new. Customer details need include=customer and the orders:read_customer scope.',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['OPEN', 'BILLED', 'PAID', 'CANCELLED'],
  })
  @ApiQuery({ name: 'since', required: false, description: 'ISO 8601 time' })
  @ApiQuery({
    name: 'limit',
    required: false,
    description: '1-100, default 25',
  })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'include', required: false, enum: ['customer'] })
  @RequireScope('orders:read')
  @Get('locations/:branchId/orders')
  listOrders(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Query() query: Record<string, string>,
  ) {
    const parsed = integrationOrderListQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues[0].message);
    }
    return this.integrations.listOrders(key, branchId, parsed.data);
  }

  @ApiOperation({
    summary: 'Cancel an order this key placed',
    description:
      'Works while the kitchen has not started cooking. A paid order cannot be cancelled here. Needs the orders:cancel scope.',
  })
  @ApiBody({ schema: z.toJSONSchema(integrationCancelOrderSchema) as never })
  @RequireScope('orders:cancel')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('locations/:branchId/orders/:orderId/cancel')
  @UsePipes(new ZodValidationPipe(integrationCancelOrderSchema))
  cancelOrder(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Body() body: { reason: string },
  ) {
    return this.integrations.cancelOrder(key, branchId, orderId, body.reason);
  }

  @ApiOperation({
    summary: 'Mark a menu item sold out for a while, or available again',
    description:
      'Body {"available":false,"minutes":60} pauses it; {"available":true} resumes it. Needs the menu:write scope.',
  })
  @ApiBody({
    schema: z.toJSONSchema(integrationMenuAvailabilitySchema) as never,
  })
  @RequireScope('menu:write')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('locations/:branchId/menu/:itemId/availability')
  @UsePipes(new ZodValidationPipe(integrationMenuAvailabilitySchema))
  setAvailability(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ) {
    return this.integrations.setMenuAvailability(
      key,
      branchId,
      itemId,
      body as never,
    );
  }

  @ApiOperation({
    summary: 'Status, items and totals of an order this key placed',
    description:
      'Add ?include=customer to also receive the customer name, mobile number, email and delivery address. That needs the orders:read_customer scope; without it the request is rejected with 403.',
  })
  @ApiQuery({ name: 'include', required: false, enum: ['customer'] })
  @RequireScope('orders:read')
  @Get('locations/:branchId/orders/:orderId')
  getOrder(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Param('orderId') orderId: string,
    @Query('include') include?: string,
  ) {
    if (include !== undefined && include !== 'customer') {
      throw new BadRequestException('include must be "customer"');
    }
    return this.integrations.getOrder(
      key,
      branchId,
      orderId,
      include === 'customer',
    );
  }

  @ApiOperation({
    summary: "A signed-in customer's points, rewards and referral link",
    description:
      'Looks the customer up by mobile number (creating the profile if new) and returns their points balance, what it is worth, the rewards it buys, and their personal referral code. Call it only for a customer your own site has signed in. Needs the orders:write scope.',
  })
  @RequireScope('orders:write')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('locations/:branchId/rewards')
  @UsePipes(new ZodValidationPipe(integrationRewardsLookupSchema))
  rewards(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Body() body: unknown,
  ) {
    return this.integrations.rewards(key, branchId, body as never);
  }

  @RequireScope('reservations:write')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('locations/:branchId/reservations')
  @UsePipes(new ZodValidationPipe(createIntegrationReservationSchema))
  createReservation(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (idempotencyKey !== undefined) {
      const parsed = integrationIdempotencyKeySchema.safeParse(idempotencyKey);
      if (!parsed.success) {
        throw new BadRequestException(parsed.error.issues[0].message);
      }
    }
    return this.integrations.createReservation(key, branchId, {
      ...(body as Record<string, unknown>),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    } as never);
  }

  @RequireScope('reservations:read')
  @Get('locations/:branchId/reservations/:reservationId')
  getReservation(
    @CurrentIntegrationKey() key: IntegrationKeyContext,
    @Param('branchId') branchId: string,
    @Param('reservationId') reservationId: string,
  ) {
    return this.integrations.getReservation(key, branchId, reservationId);
  }
}
