import { z } from 'zod';

const nodeId = z.uuid();
const rate = z.number().min(0).max(1_000_000);

const change = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('REMOVE_NODE'), nodeId }),
  z.strictObject({ op: z.literal('REMOVE_EDGE'), edgeId: z.uuid() }),
  z.strictObject({
    op: z.literal('SET_REPLICAS'),
    nodeId,
    replicas: z.number().int().min(1).max(1000),
  }),
  z.strictObject({ op: z.literal('ADD_STANDBY'), nodeId }),
]);

const failure = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('NONE') }),
  z.strictObject({
    type: z.literal('OUTAGE'),
    nodeIds: z.array(nodeId).min(1).max(20),
  }),
  z.strictObject({
    type: z.literal('LATENCY'),
    nodeId,
    addedMs: z.number().int().min(1).max(3_600_000),
  }),
  z.strictObject({
    type: z.literal('QUEUE_BACKLOG'),
    nodeId,
    arrivalPerSecond: rate,
    processingPerSecond: rate,
    durationSeconds: z.number().int().min(1).max(604_800),
    capacity: z.number().int().min(1).max(1_000_000_000).optional(),
  }),
]);

export const CreateScenario = z.strictObject({
  name: z.string().trim().min(1).max(120),
  changes: z.array(change).max(50),
  failure,
});
export type CreateScenario = z.infer<typeof CreateScenario>;
