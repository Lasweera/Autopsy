import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { WorkspaceRole } from '../../generated/prisma/client.js';

const RANK: Record<WorkspaceRole, number> = {
  VIEWER: 0,
  EDITOR: 1,
  ADMIN: 2,
  OWNER: 3,
};

/**
 * The one place that decides who may touch what. Something in another tenant's
 * workspace is reported as missing, so its existence is not revealed.
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async workspace(userId: string, workspaceId: string, minimum: WorkspaceRole) {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    this.require(member?.role, minimum);
  }

  async project(userId: string, projectId: string, minimum: WorkspaceRole) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        workspaceId: true,
        workspace: { select: { members: { where: { userId } } } },
      },
    });
    this.require(project?.workspace.members[0]?.role, minimum);
    return { projectId, workspaceId: project!.workspaceId };
  }

  async version(userId: string, versionId: string, minimum: WorkspaceRole) {
    const version = await this.prisma.architectureVersion.findUnique({
      where: { id: versionId },
      select: { projectId: true },
    });
    if (!version) throw new NotFoundException();
    return this.project(userId, version.projectId, minimum);
  }

  private require(role: WorkspaceRole | undefined, minimum: WorkspaceRole) {
    if (!role) throw new NotFoundException();
    if (RANK[role] < RANK[minimum]) {
      throw new ForbiddenException('Your role does not allow this');
    }
  }
}
