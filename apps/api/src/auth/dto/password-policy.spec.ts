import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { AcceptInvitationDto } from './accept-invitation.dto';

async function errorsFor<T extends object>(cls: new () => T, payload: object): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, payload));
  return errors.map((e) => e.property);
}

// RP-1 (2026-12-16): the public company registration (RegisterDto) is retired; the invitation acceptance keeps the rule.
describe('account-creation password has no rule beyond "not empty"', () => {
  it('accepting an invitation accepts any non-empty password', async () => {
    const token = 't'.repeat(32);
    expect(await errorsFor(AcceptInvitationDto, { token, password: '1' })).toEqual([]);
    expect(await errorsFor(AcceptInvitationDto, { token, password: '' })).toEqual(['password']);
  });
});
