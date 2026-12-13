import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  syncConflictsQuerySchema,
  syncConnectionSchema,
  syncPullQuerySchema,
  syncPushSchema,
  syncResolveSchema,
  syncSettingsSchema,
  type SessionUser,
  type SyncConflictsQueryDto,
  type SyncConnectionDto,
  type SyncPullQueryDto,
  type SyncPushDto,
  type SyncResolveDto,
  type SyncSettingsDto,
} from '@nodedr-restaurant/types';
import { AuditService } from '../audit/audit.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { InstanceAuth } from '../common/decorators/instance-auth.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SyncKeyGuard } from './sync-key.guard';
import { SyncService } from './sync.service';

/** Called by other installs (key-authenticated). */
@ApiTags('sync')
@Controller('v1/sync-peer')
@UseGuards(SyncKeyGuard)
export class SyncPeerController {
  constructor(private readonly sync: SyncService) {}

  @Get('ping')
  async ping() {
    return {
      ok: true,
      role: 'server',
      schema: await this.sync.schemaVersion(),
    };
  }

  @Get('pull')
  @UsePipes(new ZodValidationPipe(syncPullQuerySchema))
  pull(@Query() q: SyncPullQueryDto) {
    return this.sync.pull(BigInt(q.since), q.device);
  }

  @Post('push')
  @UsePipes(new ZodValidationPipe(syncPushSchema))
  push(@Body() body: SyncPushDto) {
    return this.sync.push(body.device, body.changes);
  }
}

/** Used by the settings page on this install. */
@ApiTags('sync')
@Controller('v1/sync')
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly audit: AuditService,
  ) {}

  /** Versions that lost a concurrent edit, and flagged anomalies, for manager review. */
  @InstanceAuth('settings.manage')
  @Get('conflicts')
  @UsePipes(new ZodValidationPipe(syncConflictsQuerySchema))
  conflicts(@Query() q: SyncConflictsQueryDto) {
    return this.sync.listConflicts(q.status);
  }

  @InstanceAuth('settings.manage')
  @Post('conflicts/:id/resolve')
  @UsePipes(new ZodValidationPipe(syncResolveSchema))
  async resolve(
    @Param('id') id: string,
    @Body() body: SyncResolveDto,
    @CurrentUser() user: SessionUser,
  ) {
    const done = await this.sync.resolveConflict(
      id,
      body.action,
      body.reason,
      user.id,
    );
    await this.audit.record({
      userId: user.id,
      action: 'SYNC_CONFLICT_RESOLVED',
      entity: 'sync_conflict',
      entityId: id,
      metadata: {
        resolution: done.action,
        kind: done.kind,
        table: done.tbl,
        record: done.pkKey,
        reason: body.reason.trim(),
      },
    });
    return done;
  }

  /** Devices that have synced with this server (server role only). */
  @InstanceAuth('settings.manage')
  @Get('peers')
  peers() {
    return this.sync.listPeers();
  }

  @InstanceAuth('settings.manage')
  @Post('peers/:device/revoke')
  async revoke(
    @Param('device') device: string,
    @CurrentUser() user: SessionUser,
  ) {
    await this.sync.setPeerRevoked(device, true);
    await this.audit.record({
      userId: user.id,
      action: 'SYNC_PEER_REVOKED',
      entity: 'sync_peer',
      entityId: device,
    });
    return { ok: true };
  }

  @InstanceAuth('settings.manage')
  @Post('peers/:device/restore')
  async restore(
    @Param('device') device: string,
    @CurrentUser() user: SessionUser,
  ) {
    await this.sync.setPeerRevoked(device, false);
    await this.audit.record({
      userId: user.id,
      action: 'SYNC_PEER_RESTORED',
      entity: 'sync_peer',
      entityId: device,
    });
    return { ok: true };
  }

  @InstanceAuth('settings.manage')
  @Get('status')
  status() {
    return this.sync.publicStatus();
  }

  @InstanceAuth('settings.manage')
  @Post('test')
  @UsePipes(new ZodValidationPipe(syncConnectionSchema))
  async test(@Body() body: SyncConnectionDto) {
    try {
      return await this.sync.testConnection(body.serverUrl, body.apiKey);
    } catch (e) {
      throw new BadRequestException(
        e instanceof Error ? e.message : 'Connection failed',
      );
    }
  }

  @InstanceAuth('settings.manage')
  @Put('settings')
  @UsePipes(new ZodValidationPipe(syncSettingsSchema))
  async enable(@Body() body: SyncSettingsDto) {
    try {
      await this.sync.enable(body.serverUrl, body.apiKey, body.mode);
    } catch (e) {
      throw new BadRequestException(
        e instanceof Error ? e.message : 'Sync failed',
      );
    }
    return this.sync.publicStatus();
  }

  @InstanceAuth('settings.manage')
  @Post('run')
  async run() {
    try {
      const r = await this.sync.runOnce();
      return { ...r, ...(await this.sync.publicStatus()) };
    } catch (e) {
      throw new BadRequestException(
        e instanceof Error ? e.message : 'Sync failed',
      );
    }
  }

  @InstanceAuth('settings.manage')
  @Post('disable')
  async disable() {
    await this.sync.disable();
    return this.sync.publicStatus();
  }
}
