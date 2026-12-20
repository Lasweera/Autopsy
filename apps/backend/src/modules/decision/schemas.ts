import { z } from 'zod';

const text = z.string().trim().min(1).max(4000);
const ids = z.array(z.uuid()).max(50).default([]);

export const RecordDecision = z.strictObject({
  title: z.string().trim().min(1).max(200),
  context: text,
  decision: text,
  consequences: text,
  reviewCondition: z.string().trim().min(1).max(1000),
  alternatives: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(200),
        reason: z.string().trim().min(1).max(1000),
      }),
    )
    .max(10)
    .default([]),
  evidenceIds: ids,
  assumptionIds: ids,
});
export type RecordDecision = z.infer<typeof RecordDecision>;

export const RecordReplay = z.strictObject({
  verdict: z.enum(['HOLDS', 'REVISIT']),
  note: z.string().trim().min(1).max(4000),
});
export type RecordReplay = z.infer<typeof RecordReplay>;

export const DecideStatus = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('ACCEPTED') }),
  z.strictObject({ status: z.literal('REJECTED') }),
  z.strictObject({
    status: z.literal('SUPERSEDED'),
    supersededById: z.uuid(),
  }),
]);
export type DecideStatus = z.infer<typeof DecideStatus>;
