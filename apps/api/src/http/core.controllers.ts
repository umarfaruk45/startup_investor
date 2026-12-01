import { Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod/v4';
import { DECLINE_REASONS, INTRO_STATUSES } from '@sip/domain';
import { AppConfig, CONFIG } from '../config';
import { AuthUser, CurrentUser, Public, RequirePermission, signDevToken } from '../common/auth';
import { validate } from '../common/http';
import { DB, Db, schema } from '../db/db.module';
import { VerificationService } from '../identity/verification.service';
import { IntroductionsService } from '../introductions/introductions.service';
import { MatchingService } from '../matching/matching.service';
import { ProfilesService, SELF_SERVE_ROLES } from '../profiles/profiles.service';

@Controller()
export class HealthController {
  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }
}

@Controller('me')
export class MeController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly verification: VerificationService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Post('onboard')
  onboard(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { role } = validate(z.object({ role: z.enum(SELF_SERVE_ROLES) }), body);
    return this.profiles.onboard(user, role);
  }

  @Post('verification')
  startVerification(@CurrentUser() user: AuthUser) {
    return this.verification.start(user);
  }
}

@Controller('startups')
export class StartupsController {
  constructor(
    private readonly profiles: ProfilesService,
    private readonly matching: MatchingService,
  ) {}

  @Post()
  @RequirePermission('startup.manage')
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.profiles.createStartup(user, body);
  }

  @Get('mine')
  @RequirePermission('startup.view_own')
  mine(@CurrentUser() user: AuthUser) {
    return this.profiles.myStartup(user);
  }

  @Post('prefill-from-deck')
  @RequirePermission('startup.edit_profile')
  prefill(@Body() body: unknown) {
    const { text } = validate(z.object({ text: z.string().min(1).max(200_000) }), body);
    return this.profiles.prefillFromDeck(text);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.profiles.getStartup(user, id);
  }

  @Put(':id')
  @RequirePermission('startup.edit_profile')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.profiles.updateStartup(user, id, body);
  }

  /** "Not matched yet" screen data (F-15). */
  @Get(':id/match-status')
  matchStatus(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.matching.matchStatus(user, id);
  }
}

@Controller('investors')
export class InvestorsController {
  constructor(private readonly profiles: ProfilesService) {}

  @Put('me')
  @RequirePermission('investor.manage_criteria')
  upsert(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.profiles.upsertInvestor(user, body);
  }

  @Get('me')
  @RequirePermission('investor.manage_criteria')
  me(@CurrentUser() user: AuthUser) {
    return this.profiles.myInvestor(user);
  }
}

const RespondBody = z.object({ reason: z.enum(DECLINE_REASONS).optional(), note: z.string().max(500).optional() });

@Controller('introductions')
export class IntroductionsController {
  constructor(private readonly intros: IntroductionsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.intros.listForUser(user);
  }

  @Post(':id/accept')
  @RequirePermission('intro.respond')
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.intros.respond(user, id, 'accept', {});
  }

  @Post(':id/decline')
  @RequirePermission('intro.respond')
  decline(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.intros.respond(user, id, 'decline', validate(RespondBody, body ?? {}));
  }

  @Post(':id/progress')
  @RequirePermission('intro.update_progress')
  progress(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { status } = validate(z.object({ status: z.enum(INTRO_STATUSES) }), body);
    return this.intros.updateProgress(user, id, status);
  }
}

/** One-click links from the weekly email (ADR-022). GET only describes; POST acts. */
@Controller('intro-links')
export class IntroLinksController {
  constructor(private readonly intros: IntroductionsService) {}

  @Public()
  @Get(':token')
  describe(@Param('token') token: string) {
    return this.intros.describeLink(token);
  }

  @Public()
  @Post(':token')
  respond(@Param('token') token: string, @Body() body: unknown) {
    return this.intros.respondByToken(token, validate(RespondBody, body ?? {}));
  }
}

/** Development-only helpers. The module is not loaded when AUTH_MODE is not "dev". */
@Controller('dev')
export class DevController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Get('users')
  users() {
    return this.db.select({ email: schema.users.email, name: schema.users.name, roles: schema.users.roles }).from(schema.users);
  }

  @Public()
  @Post('login')
  async login(@Body() body: unknown, @Query('mfa') mfa?: string) {
    const { email } = validate(z.object({ email: z.string().email() }), body);
    const [u] = await this.db.select().from(schema.users).where(eq(schema.users.email, email.toLowerCase()));
    if (!u) throw new NotFoundException('unknown user; run npm run db:seed');
    return { token: await signDevToken(this.config, u, mfa !== 'false') };
  }
}
