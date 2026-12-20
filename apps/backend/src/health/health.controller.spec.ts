import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service.js';
import { HealthController } from './health.controller.js';

const controller = (findFirst: () => Promise<unknown>) =>
  new HealthController({ project: { findFirst } } as unknown as PrismaService);

describe('HealthController', () => {
  it('is ready when the database answers', async () => {
    await expect(controller(async () => null).ready()).resolves.toEqual({
      status: 'ok',
    });
  });

  it('hides the database error when not ready', async () => {
    const failing = controller(() => Promise.reject(new Error('secret-host')));
    const error = await failing.ready().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as Error).message).not.toContain('secret-host');
  });
});
