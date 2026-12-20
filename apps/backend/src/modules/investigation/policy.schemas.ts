import { SEVERITIES } from '@autopsy/analysis-engine';
import { NODE_TYPES } from '@autopsy/domain';
import { z } from 'zod';

const type = z.enum(NODE_TYPES);

export const CreatePolicy = z.strictObject({
  name: z.string().trim().min(1).max(200),
  severity: z.enum(SEVERITIES),
  rule: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('FORBIDDEN_DEPENDENCY'),
      fromType: type,
      toType: type,
    }),
    z.strictObject({
      kind: z.literal('REQUIRED_PROPERTY'),
      nodeType: type,
      property: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,59}$/),
    }),
    z.strictObject({
      kind: z.literal('MINIMUM_REPLICAS'),
      nodeType: type,
      minimum: z.number().int().min(2).max(100),
    }),
  ]),
});
export type CreatePolicy = z.infer<typeof CreatePolicy>;
