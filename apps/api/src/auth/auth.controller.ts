import { Controller, Get, Inject, Req } from '@nestjs/common';
import type { AdapterSet, Principal } from '@pb/adapters';
import type { Principal as PrincipalDto } from '@pb/contracts';
import { ADAPTERS, CONFIG, MOCK_USERS } from '../common/tokens.js';
import { ProblemError } from '../common/problem.js';
import type { ApiConfig } from '../config.js';
import type { MockUser } from '../connections/factories.mock.js';
import { CurrentPrincipal, Public } from './principal.js';
import type { RequestWithPrincipal } from './principal.js';

@Controller('api/v1/auth')
export class AuthController {
  constructor(
    @Inject(ADAPTERS) private readonly adapters: AdapterSet,
    @Inject(CONFIG) private readonly config: ApiConfig,
    @Inject(MOCK_USERS) private readonly madeUpPeople: readonly MockUser[],
  ) {}

  @Get('me')
  me(@CurrentPrincipal() principal: Principal, @Req() req: RequestWithPrincipal): PrincipalDto {
    return { ...principal, mockIdentity: req.mockIdentity ?? false };
  }

  /**
   * The role switcher's choices. Exists only while the mock identity adapter is wired in; never in
   * production. The people come from the MOCK_USERS provider, which the door to the stand-ins
   * fills: this file knows nothing of the stand-in's class (decision 0028, D5).
   */
  @Public()
  @Get('mock-users')
  mockUsers(): {
    users: { id: string; externalId: string; displayName: string; roles: string[] }[];
  } {
    if (this.config.NODE_ENV === 'production' || this.adapters.identity.info.kind !== 'mock') {
      throw new ProblemError(404, 'not-found', 'Not available');
    }
    return {
      users: this.madeUpPeople.map((u) => ({
        id: u.id,
        externalId: u.externalId,
        displayName: u.displayName,
        roles: [...u.roles],
      })),
    };
  }
}
