import {
  BadRequestException,
  type ArgumentMetadata,
  type PipeTransform,
} from '@nestjs/common';

interface Headers {
  setHeader(name: string, value: string): void;
}

/** The API serves JSON only, so responses may do nothing in a browser. */
export function securityHeaders(
  _request: unknown,
  response: Headers,
  next: () => void,
) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'",
  );
  // Answers hold private architecture data and session tokens.
  response.setHeader('Cache-Control', 'no-store');
  next();
}

const hasNul = (value: unknown): boolean => {
  if (typeof value === 'string') return value.includes('\0');
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([k, v]) => k.includes('\0') || hasNul(v));
};

/** PostgreSQL cannot store a NUL character: refuse it instead of failing. */
export class NoNulCharacters implements PipeTransform {
  transform(value: unknown, { type }: ArgumentMetadata) {
    if (type !== 'custom' && hasNul(value)) {
      throw new BadRequestException({
        code: 'INVALID_CHARACTER',
        message: 'Text cannot contain a NUL character',
      });
    }
    return value;
  }
}
