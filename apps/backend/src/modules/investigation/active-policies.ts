import type { Policy } from '@autopsy/analysis-engine';
import type { PrismaService } from '../../database/prisma.service.js';

/** The rules a project holds itself to now, in a stable order. */
export async function activePolicies(
  prisma: PrismaService,
  projectId: string,
): Promise<Policy[]> {
  const rows = await prisma.policyRule.findMany({
    where: { projectId, retiredAt: null },
    orderBy: { id: 'asc' },
  });
  return rows.map(({ id, name, severity, rule }) => ({
    id,
    name,
    severity,
    rule,
  })) as unknown as Policy[];
}
