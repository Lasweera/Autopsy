import { SEVERITIES } from '@autopsy/analysis-engine';
import { z } from 'zod';

const flag = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

/** The same settings as a query string and as a JSON body. */
export const ReportSettingsQuery = z.strictObject({
  minSeverity: z.enum(SEVERITIES).optional(),
  includeEvidence: flag,
  includeAssumptions: flag,
  includeComponents: flag,
});

export const ReportSettingsBody = z.strictObject({
  minSeverity: z.enum(SEVERITIES).optional(),
  includeEvidence: z.boolean().optional(),
  includeAssumptions: z.boolean().optional(),
  includeComponents: z.boolean().optional(),
});
