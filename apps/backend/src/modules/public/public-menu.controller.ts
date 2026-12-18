import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UsePipes,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import {
  publicOrderSchema,
  publicPaymentRequestSchema,
  publicRequestSchema,
} from '@nodedr-restaurant/types';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PublicMenuService } from './public-menu.service';

// Deliberately unauthenticated — this is the customer-facing table-QR menu
// and ordering flow. No @Auth() here on purpose: a guest scanning a table's
// QR code has no account. Only reachable by the opaque per-table qrToken,
// never by a guessable id — see TablesService.rotateQrToken.
@ApiTags('public')
@Controller('v1/public')
export class PublicMenuController {
  constructor(private readonly publicMenuService: PublicMenuService) {}

  // Unauthenticated and returns the full menu — rate limit it like other
  // public GET endpoints so it can't be scraped at high volume.
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('menu/:qrToken')
  getMenu(@Param('qrToken') qrToken: string) {
    return this.publicMenuService.getMenuByQrToken(qrToken);
  }

  // Tighter than the app-wide default (300/min) — this is unauthenticated
  // and directly creates kitchen tickets, so it's a more attractive abuse
  // target than an authenticated staff endpoint.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('menu/:qrToken/order')
  @UsePipes(new ZodValidationPipe(publicOrderSchema))
  createOrder(
    @Req() req: Request,
    @Param('qrToken') qrToken: string,
    @Body() body: unknown,
    @Headers('x-table-session') sessionToken?: string,
    @Headers('x-table-access') accessToken?: string,
    @Headers('x-table-device') deviceId?: string,
  ) {
    const { items, guestName, payment, idempotencyKey } = body as {
      items: never;
      guestName: string;
      payment?: 'CASH' | 'ONLINE';
      idempotencyKey?: string;
    };
    return this.publicMenuService.createOrder(qrToken, items, guestName, {
      payment,
      idempotencyKey,
      sessionToken,
      accessToken,
      source: {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        deviceId,
      },
    });
  }

  // Starts the guest's online payment (Stripe or whichever gateway is on). The amount is the server's bill.
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('menu/:qrToken/orders/:orderId/pay-online')
  payOnline(
    @Req() req: Request,
    @Param('qrToken') qrToken: string,
    @Param('orderId') orderId: string,
    @Body() body: { origin?: string },
    @Headers('x-table-session') sessionToken?: string,
    @Headers('x-table-device') deviceId?: string,
  ) {
    return this.publicMenuService.payOnline(
      qrToken,
      orderId,
      typeof body?.origin === 'string' ? body.origin.slice(0, 200) : undefined,
      sessionToken,
      { ip: req.ip, userAgent: req.headers['user-agent'], deviceId },
    );
  }

  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('menu/:qrToken/orders/:orderId/pay-cash')
  payCash(
    @Req() req: Request,
    @Param('qrToken') qrToken: string,
    @Param('orderId') orderId: string,
    @Headers('x-table-session') sessionToken?: string,
    @Headers('x-table-device') deviceId?: string,
  ) {
    return this.publicMenuService.switchToCash(qrToken, orderId, sessionToken, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      deviceId,
    });
  }

  // "Request bill" from the guest's phone. Cash and card only tell the
  // cashier's POS which table to walk to and how they will pay; M-Pesa sends a
  // real STK push (no checkoutUrl) and needs the phone number. See
  // PublicMenuService.requestPayment.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('menu/:qrToken/orders/:orderId/request-payment')
  @UsePipes(new ZodValidationPipe(publicPaymentRequestSchema))
  requestPayment(
    @Param('qrToken') qrToken: string,
    @Param('orderId') orderId: string,
    @Body() body: unknown,
    @Headers('x-table-session') sessionToken?: string,
    @Headers('x-table-access') accessToken?: string,
  ) {
    const dto = body as {
      method: 'CASH' | 'CARD' | 'MPESA';
      phone?: string;
      origin?: string;
    };
    return this.publicMenuService.requestPayment(qrToken, orderId, dto.method, {
      sessionToken,
      accessToken,
      phone: dto.phone,
      origin:
        typeof dto.origin === 'string' ? dto.origin.slice(0, 200) : undefined,
    });
  }

  // Wrong codes are also counted per session on the server (locks after 8); this is the outer rate limit.
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @Post('menu/:qrToken/session')
  joinSession(
    @Param('qrToken') qrToken: string,
    @Body() body: { code?: string; joinToken?: string },
    @Req() req: Request,
  ) {
    return this.publicMenuService.joinSession(
      qrToken,
      typeof body?.code === 'string' ? body.code.slice(0, 20) : '',
      req.ip,
      typeof body?.joinToken === 'string'
        ? body.joinToken.slice(0, 80)
        : undefined,
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('menu/:qrToken/session')
  sessionState(
    @Param('qrToken') qrToken: string,
    @Headers('x-table-session') sessionToken?: string,
  ) {
    return this.publicMenuService.sessionState(qrToken, sessionToken);
  }

  // Seated-table scan join: one tap on the guest page trades the printed table
  // QR for a device-bound pass (see TableSessionsService.joinByScan). Same
  // outer throttle as code joins; per-source lockout applies server-side.
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @Post('menu/:qrToken/session/scan')
  joinByScan(
    @Param('qrToken') qrToken: string,
    @Body() body: { deviceId?: string },
    @Req() req: Request,
  ) {
    return this.publicMenuService.joinByScan(
      qrToken,
      req.ip,
      req.headers['user-agent'],
      typeof body?.deviceId === 'string'
        ? body.deviceId.slice(0, 120)
        : undefined,
    );
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('menu/:qrToken/status')
  getStatus(
    @Req() req: Request,
    @Param('qrToken') qrToken: string,
    @Headers('x-table-session') sessionToken?: string,
    @Headers('x-table-device') deviceId?: string,
  ) {
    return this.publicMenuService.getStatus(qrToken, sessionToken, {
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      deviceId,
    });
  }

  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('menu/:qrToken/request')
  @UsePipes(new ZodValidationPipe(publicRequestSchema))
  createRequest(
    @Req() req: Request,
    @Param('qrToken') qrToken: string,
    @Body() body: unknown,
    @Headers('x-table-session') sessionToken?: string,
    @Headers('x-table-access') accessToken?: string,
    @Headers('x-table-device') deviceId?: string,
  ) {
    return this.publicMenuService.createRequest(
      qrToken,
      (body as { type: 'WAITER' | 'BILL' }).type,
      sessionToken,
      accessToken,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        deviceId,
      },
    );
  }
}
