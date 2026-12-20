import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { AccessService } from '../workspace/access.service.js';
import type { SaveLayout } from './schemas.js';

type Positions = SaveLayout['positions'];

@Injectable()
export class LayoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async get(userId: string, versionId: string) {
    const { projectId } = await this.access.version(
      userId,
      versionId,
      'VIEWER',
    );
    return { positions: await this.positions(projectId) };
  }

  /** Merges, so components absent from this version keep their places. */
  async save(userId: string, versionId: string, input: SaveLayout) {
    const { projectId } = await this.access.version(
      userId,
      versionId,
      'EDITOR',
    );
    const merged = { ...(await this.positions(projectId)), ...input.positions };
    // Long-deleted components would otherwise pile up for ever.
    const positions =
      Object.keys(merged).length > 5000 ? input.positions : merged;
    await this.prisma.projectLayout.upsert({
      where: { projectId },
      create: { projectId, positions },
      update: { positions },
    });
  }

  private async positions(projectId: string): Promise<Positions> {
    const row = await this.prisma.projectLayout.findUnique({
      where: { projectId },
    });
    return (row?.positions ?? {}) as Positions;
  }
}
