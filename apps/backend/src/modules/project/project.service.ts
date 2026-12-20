import { ConflictException, Injectable } from '@nestjs/common';
import { isUniqueViolation } from '../../database/errors.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccessService } from '../workspace/access.service.js';

const nameTaken = (error: unknown): never => {
  if (!isUniqueViolation(error)) throw error;
  throw new ConflictException({
    code: 'PROJECT_NAME_TAKEN',
    message: 'This workspace already has a project with that name',
  });
};

@Injectable()
export class ProjectService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
  ) {}

  /** Membership is part of the query, so no filter can widen it. */
  list(
    userId: string,
    workspaceId: string | undefined,
    take: number,
    skip: number,
  ) {
    return this.prisma.project.findMany({
      where: { workspaceId, workspace: { members: { some: { userId } } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take,
      skip,
    });
  }

  async get(userId: string, id: string) {
    await this.access.project(userId, id, 'VIEWER');
    return this.prisma.project.findUniqueOrThrow({ where: { id } });
  }

  async create(
    userId: string,
    data: { workspaceId: string; name: string; description?: string },
  ) {
    await this.access.workspace(userId, data.workspaceId, 'EDITOR');
    const project = await this.prisma.project.create({ data }).catch(nameTaken);
    await this.audit.record({
      action: 'project.create',
      actorId: userId,
      workspaceId: data.workspaceId,
      targetId: project.id,
    });
    return project;
  }

  async update(
    userId: string,
    id: string,
    changes: { name?: string; description?: string | null; archived?: boolean },
  ) {
    const { archived, ...data } = changes;
    const minimum = archived === undefined ? 'EDITOR' : 'ADMIN';
    const { workspaceId } = await this.access.project(userId, id, minimum);
    const archivedAt =
      archived === undefined ? undefined : archived ? new Date() : null;
    const project = await this.prisma.project
      .update({ where: { id }, data: { ...data, archivedAt } })
      .catch(nameTaken);
    await this.audit.record({
      action: 'project.update',
      actorId: userId,
      workspaceId,
      targetId: id,
    });
    return project;
  }
}
