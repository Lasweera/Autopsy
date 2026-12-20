import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness: the process is serving requests. */
  @Get()
  live() {
    return { status: 'ok' };
  }

  /** Readiness: the database is reachable and migrated. */
  @Get('ready')
  async ready() {
    try {
      await this.prisma.project.findFirst({ select: { id: true } });
    } catch {
      // The cause is withheld: it can carry hosts and credentials.
      throw new ServiceUnavailableException('Database is not ready');
    }
    return { status: 'ok' };
  }
}
