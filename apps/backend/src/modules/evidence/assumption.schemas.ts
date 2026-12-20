import { z } from 'zod';

export const ASSUMPTION_STATUSES = ['OPEN', 'CONFIRMED', 'REJECTED'] as const;
export const ASSUMPTION_CONFIDENCE = ['LOW', 'MEDIUM', 'HIGH'] as const;

const reviewDate = z.iso.date();

export const RecordAssumption = z.strictObject({
  elementIds: z.array(z.uuid()).min(1).max(20),
  statement: z.string().trim().min(1).max(1000),
  rationale: z.string().trim().min(1).max(2000),
  owner: z.string().trim().min(1).max(120),
  confidence: z.enum(ASSUMPTION_CONFIDENCE),
  reviewDate,
});
export type RecordAssumption = z.infer<typeof RecordAssumption>;

/** What it claims is fixed. Only where it stands can change. */
export const ReviewAssumption = z
  .strictObject({
    status: z.enum(ASSUMPTION_STATUSES).optional(),
    reviewDate: reviewDate.optional(),
  })
  .refine((v) => v.status || v.reviewDate, 'Nothing to change');
export type ReviewAssumption = z.infer<typeof ReviewAssumption>;
