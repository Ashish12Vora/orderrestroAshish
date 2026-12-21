import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { SessionUser } from '@nodedr-restaurant/types';
import { z } from 'zod';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { MydataService } from './mydata.service';

const settingsSchema = z.object({
  enabled: z.boolean(),
  environment: z.enum(['TEST', 'PRODUCTION']),
  aadeUserId: z.string().max(80),
  // Write-only: omitted or empty keeps the stored key.
  subscriptionKey: z.string().max(200).optional(),
  seriesPrefix: z.string().min(1).max(12),
  establishment: z.number().int().min(0).max(9999),
  vatCategories: z.record(z.string(), z.number().int().min(1).max(10)),
});

@ApiTags('mydata')
@Controller('v1/mydata')
export class MydataController {
  constructor(
    private readonly service: MydataService,
    private readonly branchAccess: BranchAccessService,
  ) {}

  @Auth('settings.manage')
  @Get('settings')
  async settings(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.service.getSettings(user.restaurantId, branchId);
  }

  @Auth('settings.manage')
  @Put('settings')
  async save(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    const parsed = settingsSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException('Invalid myDATA settings');
    return this.service.saveSettings(
      user.restaurantId,
      user.id,
      branchId,
      parsed.data,
    );
  }

  @Auth('settings.manage')
  @Get('records')
  async records(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Query('take') take?: string,
    @Query('skip') skip?: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.service.records(
      user.restaurantId,
      branchId,
      Number(take) || 50,
      Number(skip) || 0,
    );
  }

  @Auth('settings.manage')
  @Post('send')
  async send(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.service.sendNow(user.restaurantId, branchId);
  }

  @Auth('settings.manage')
  @Get('export.xml')
  @Header('Content-Type', 'application/xml; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="mydata-documents.xml"')
  async export(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.service.exportXml(user.restaurantId, branchId);
  }
}
