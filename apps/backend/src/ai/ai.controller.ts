import {
  Body,
  Controller,
  Post,
  Req,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  aiChatSchema,
  aiExecuteActionSchema,
  type AiChatDto,
  type AiExecuteActionDto,
} from '@nodedr-restaurant/types';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AiService } from './ai.service';
import type { AuthenticatedRequest } from '../common/types/authenticated-request';

// Authentication stays JWT-only, as before: individual MCP tools already
// enforce their own permissions inside the service. This PR only adds
// boundary validation and tighter per-route throttles because both routes
// call paid/external providers.
@UseGuards(JwtAuthGuard)
@Controller('v1/ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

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
