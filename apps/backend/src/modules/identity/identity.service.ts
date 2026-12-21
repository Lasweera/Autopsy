import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Principal } from '../../common/http.js';
import { isUniqueViolation } from '../../database/errors.js';
import { AuditService } from '../audit/audit.service.js';
import { IdentityRepository } from './identity.repository.js';
import { Mailer } from './mailer.js';
import { hashPassword, verifyPassword } from './password.js';

const SESSION_HOURS = 12;

/** Only the digest is stored, so a database leak does not leak sessions. */
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class IdentityService {
  /** Compared against when the email is unknown, to level response times. */
  private readonly dummyHash = hashPassword(randomBytes(16).toString('hex'));

  constructor(
    private readonly users: IdentityRepository,
    private readonly audit: AuditService,
    private readonly mailer: Mailer,
  ) {}

  async register(email: string, password: string) {
    const passwordHash = await hashPassword(password);
    let account: { userId: string; workspaceId: string };
    try {
      account = await this.users.createUserWithWorkspace(email, passwordHash);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw new ConflictException({
        code: 'EMAIL_TAKEN',
        message: 'That email is already registered',
      });
    }
    await this.audit.record({
      action: 'auth.register',
      actorId: account.userId,
      workspaceId: account.workspaceId,
    });
    return {
      ...(await this.startSession(account.userId)),
      workspaceId: account.workspaceId,
    };
  }

  async login(email: string, password: string) {
    const user = await this.users.findUserByEmail(email);
    const valid = await verifyPassword(
      password,
      user?.passwordHash ?? (await this.dummyHash),
    );
    if (!user || !valid) {
      await this.audit.record({
        action: 'auth.login_failed',
        actorId: user?.id,
      });
      throw new UnauthorizedException('Wrong email or password');
    }
    await this.audit.record({ action: 'auth.login', actorId: user.id });
    return this.startSession(user.id);
  }

  async logout({ sessionId, userId }: Principal) {
    await this.users.deleteSession(sessionId);
    await this.audit.record({ action: 'auth.logout', actorId: userId });
  }

  /** Asks for the current password, so a borrowed session cannot do this. */
  async changePassword(
    { userId, sessionId }: Principal,
    current: string,
    next: string,
  ) {
    const user = await this.users.findUser(userId);
    if (!(await verifyPassword(current, user.passwordHash))) {
      // Not 401: the session is fine, and the app would sign out on that.
      throw new ForbiddenException({
        code: 'WRONG_PASSWORD',
        message: 'The current password is wrong',
      });
    }
    await this.users.setPassword(userId, await hashPassword(next), sessionId);
    await this.audit.record({ action: 'auth.password', actorId: userId });
  }

  async me({ userId }: Principal) {
    const user = await this.users.findUser(userId);
    return { email: user.email, emailVerified: user.emailVerifiedAt !== null };
  }

  /** Answers the same whether or not the address has an account. */
  async requestReset(email: string) {
    const user = await this.users.findUserByEmail(email);
    if (!user) return;
    const code = await this.issue(user.id, 'RESET', 30);
    await this.mailer.send({
      to: user.email,
      subject: 'Reset your Architecture Autopsy password',
      text: `Use this code to choose a new password. It works once, for 30 minutes.\n\n${code}\n\nIf you did not ask for this, ignore this message: your password has not changed.`,
    });
    await this.audit.record({
      action: 'auth.reset_requested',
      actorId: user.id,
    });
  }

  async confirmReset(code: string, password: string) {
    const userId = await this.users.consumeToken('RESET', digest(code));
    if (!userId) throw this.badCode();
    await this.users.resetPassword(userId, await hashPassword(password));
    await this.audit.record({ action: 'auth.reset', actorId: userId });
  }

  async requestVerification({ userId }: Principal) {
    const user = await this.users.findUser(userId);
    if (user.emailVerifiedAt) return;
    const code = await this.issue(user.id, 'VERIFY', 60 * 24);
    await this.mailer.send({
      to: user.email,
      subject: 'Confirm your email for Architecture Autopsy',
      text: `Use this code to confirm your address. It works once, for 24 hours.\n\n${code}`,
    });
  }

  async confirmVerification(code: string) {
    const userId = await this.users.consumeToken('VERIFY', digest(code));
    if (!userId) throw this.badCode();
    await this.users.markVerified(userId);
    await this.audit.record({ action: 'auth.verified', actorId: userId });
  }

  private async issue(
    userId: string,
    kind: 'RESET' | 'VERIFY',
    minutes: number,
  ) {
    const code = randomBytes(24).toString('base64url');
    await this.users.issueToken(
      userId,
      kind,
      digest(code),
      new Date(Date.now() + minutes * 60_000),
    );
    return code;
  }

  private badCode() {
    return new BadRequestException({
      code: 'BAD_CODE',
      message: 'That code is wrong, expired or already used',
    });
  }

  async logoutAll({ userId }: Principal) {
    await this.users.deleteSessions(userId);
    await this.audit.record({ action: 'auth.logout_all', actorId: userId });
  }

  async authenticate(token: string): Promise<Principal | null> {
    const session = await this.users.findSession(digest(token));
    return session && { userId: session.userId, sessionId: session.id };
  }

  private async startSession(userId: string) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000);
    await this.users.createSession(userId, digest(token), expiresAt);
    return { token, expiresAt: expiresAt.toISOString() };
  }
}
