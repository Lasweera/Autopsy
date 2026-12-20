import { z } from 'zod';

/** `limit` and `offset` for a list. Without them the newest `max` come back. */
export const page = (max: number) =>
  z.strictObject({
    limit: z.coerce.number().int().min(1).max(max).default(max),
    offset: z.coerce.number().int().min(0).default(0),
  });

export type Page = z.infer<ReturnType<typeof page>>;
