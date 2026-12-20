import { z } from 'zod';

export const EVIDENCE_KINDS = [
  'DOCUMENT',
  'CONFIGURATION',
  'OBSERVATION',
  'REVIEW',
  'OTHER',
] as const;

export const RecordTrace = z.strictObject({
  content: z
    .string()
    .min(1)
    .max(256 * 1024),
});
export type RecordTrace = z.infer<typeof RecordTrace>;

export const RecordEvidence = z.strictObject({
  elementId: z.uuid(),
  kind: z.enum(EVIDENCE_KINDS),
  stance: z.enum(['SUPPORTS', 'CONTRADICTS']),
  summary: z.string().trim().min(1).max(1000),
  // A pointer for people to follow. The platform never fetches it.
  source: z.string().trim().min(1).max(500).optional(),
});
export type RecordEvidence = z.infer<typeof RecordEvidence>;
