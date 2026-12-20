import {
  CRITICALITIES,
  EDGE_DIRECTIONS,
  EDGE_TYPES,
  MANUAL_STATUSES,
  NODE_TYPES,
} from '@autopsy/domain';
import { z } from 'zod';

/** VERIFIED is accepted only with recorded evidence: see the commands. */
const status = z.enum([...MANUAL_STATUSES, 'VERIFIED']);
const name = z.string().trim().min(1).max(200);
const text = z.string().max(2000);
const short = z.string().trim().min(1).max(200);
const properties = z
  .record(
    z.string().min(1).max(100),
    z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]),
  )
  .refine((value) => Object.keys(value).length <= 50, 'At most 50 properties');
const tags = z.array(z.string().trim().min(1).max(50)).max(30);
const confidence = z.strictObject({
  value: z.number().min(0).max(1),
  reason: z.string().trim().min(1).max(500),
});

export const CreateNode = z.strictObject({
  // Supplied by an editor that is redoing a command; otherwise generated.
  id: z.uuid().optional(),
  externalId: short.optional(),
  name,
  type: z.enum(NODE_TYPES),
  description: text.optional(),
  criticality: z.enum(CRITICALITIES).default('MEDIUM'),
  environment: short.optional(),
  properties: properties.default({}),
  tags: tags.default([]),
});

export const UpdateNode = z.strictObject({
  externalId: short.nullable().optional(),
  name: name.optional(),
  type: z.enum(NODE_TYPES).optional(),
  description: text.nullable().optional(),
  criticality: z.enum(CRITICALITIES).optional(),
  environment: short.nullable().optional(),
  properties: properties.optional(),
  tags: tags.optional(),
});

export const CreateEdge = z.strictObject({
  id: z.uuid().optional(),
  sourceNodeId: z.uuid(),
  targetNodeId: z.uuid(),
  type: z.enum(EDGE_TYPES),
  direction: z.enum(EDGE_DIRECTIONS).default('DIRECTED'),
  properties: properties.default({}),
  verificationStatus: status.default('DECLARED'),
  confidence: confidence.optional(),
});

/** Endpoints are fixed: to move an edge, remove it and add another. */
export const UpdateEdge = z.strictObject({
  type: z.enum(EDGE_TYPES).optional(),
  direction: z.enum(EDGE_DIRECTIONS).optional(),
  properties: properties.optional(),
  verificationStatus: status.optional(),
  confidence: confidence.nullable().optional(),
});

export const CreateDraft = z.strictObject({
  fromVersionId: z.uuid().optional(),
  changeSummary: z.string().max(500).optional(),
});

const coordinate = z.number().min(0).max(100_000);

export const SaveLayout = z.strictObject({
  positions: z
    .record(z.uuid(), z.strictObject({ x: coordinate, y: coordinate }))
    .refine((value) => Object.keys(value).length <= 2000, 'At most 2000 nodes'),
});

export type SaveLayout = z.infer<typeof SaveLayout>;
export type CreateNode = z.infer<typeof CreateNode>;
export type UpdateNode = z.infer<typeof UpdateNode>;
export type CreateEdge = z.infer<typeof CreateEdge>;
export type UpdateEdge = z.infer<typeof UpdateEdge>;
export type CreateDraft = z.infer<typeof CreateDraft>;
