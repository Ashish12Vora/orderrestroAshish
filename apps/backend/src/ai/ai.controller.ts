import { Body, Controller, Post, Req, UsePipes } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  aiChatSchema,
  aiExecuteActionSchema,
  type AiChatDto,
  type AiExecuteActionDto,
} from '@nodedr-restaurant/types';
import { Auth } from '../common/decorators/auth.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AiService } from './ai.service';
import type { AuthenticatedRequest } from '../common/types/authenticated-request';

// The Ask assistant reads across reports, menu, inventory and staff actions,
// so it requires the same dashboard-sales permission as the pages it serves.
// Both routes call paid/external providers, hence tighter per-route throttles
// on top of the global one.
@Controller('v1/ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Auth('dashboard.sales.view')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('chat')
  @UsePipes(new ZodValidationPipe(aiChatSchema))
  async chat(@Body() dto: AiChatDto, @Req() req: AuthenticatedRequest) {
    const user = req.user;
    return this.aiService.processChat({
      user,
      messages: dto.messages,
      branchId: dto.branchId,
      model: dto.model,
    });
  }

  @Auth('dashboard.sales.view')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('execute-action')
  @UsePipes(new ZodValidationPipe(aiExecuteActionSchema))
  async executeAction(
    @Body() dto: AiExecuteActionDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = req.user;
    return this.aiService.executeAction({
      user,
      branchId: dto.branchId,
      actionPayload: dto.actionPayload,
    });
  }
}
