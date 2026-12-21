export interface Env {
  DATABASE_URL: string;
  PORT: number;
  WEB_ORIGIN: string;
  JOB_WORKER: boolean;
  /** Unset: there is no metrics address. */
  METRICS_TOKEN?: string;
  /** Both unset: there is no AI explainer. */
  AI_URL?: string;
  AI_MODEL?: string;
  /** Whether experiments may be requested, approved and queued. */
  /** Unset: mail is written to the log. */
  SMTP_URL?: string;
  MAIL_FROM: string;
  EXPERIMENTS: boolean;
  /** Whether creating a collector token needs a confirmed email address. */
  REQUIRE_CONFIRMED_EMAIL: boolean;
  /** A TrueType font file the PDF export uses, for text beyond Latin. */
  PDF_FONT?: string;
  /** Whether this process runs queued experiments. Only `npm run runner`. */
  EXPERIMENT_RUNNER: boolean;
}

/** Fails startup on missing or malformed settings. Never echoes values. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const {
    DATABASE_URL,
    PORT = '3100',
    WEB_ORIGIN = 'http://localhost:5200',
    JOB_WORKER = 'on',
    METRICS_TOKEN,
    AI_URL,
    AI_MODEL,
    SMTP_URL,
    MAIL_FROM = 'Architecture Autopsy <no-reply@localhost>',
    EXPERIMENTS = 'off',
    REQUIRE_CONFIRMED_EMAIL = 'off',
    PDF_FONT,
    EXPERIMENT_RUNNER = 'off',
  } = raw;
  if (
    typeof DATABASE_URL !== 'string' ||
    !DATABASE_URL.startsWith('postgresql://')
  ) {
    throw new Error('DATABASE_URL must be a postgresql:// URL');
  }
  const port = Number(PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }
  // One exact origin: a wildcard would let any site call the API.
  const origin = String(WEB_ORIGIN);
  if (!/^https?:\/\/[\w.-]+(:\d+)?$/.test(origin)) {
    throw new Error('WEB_ORIGIN must be one origin, such as http://host:port');
  }
  if (JOB_WORKER !== 'on' && JOB_WORKER !== 'off') {
    throw new Error('JOB_WORKER must be on or off');
  }
  for (const [name, value] of [
    ['EXPERIMENTS', EXPERIMENTS],
    ['REQUIRE_CONFIRMED_EMAIL', REQUIRE_CONFIRMED_EMAIL],
    ['EXPERIMENT_RUNNER', EXPERIMENT_RUNNER],
  ]) {
    if (value !== 'on' && value !== 'off') {
      throw new Error(`${name} must be on or off`);
    }
  }
  if (SMTP_URL && !/^smtps?:\/\//.test(String(SMTP_URL))) {
    throw new Error('SMTP_URL must start with smtp:// or smtps://');
  }
  if (METRICS_TOKEN && String(METRICS_TOKEN).length < 16) {
    throw new Error('METRICS_TOKEN must be at least 16 characters');
  }
  if (!AI_URL !== !AI_MODEL) {
    throw new Error('AI_URL and AI_MODEL must be set together');
  }
  // Loopback only: architecture data must not leave this machine.
  if (
    AI_URL &&
    !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(String(AI_URL))
  ) {
    throw new Error(
      'AI_URL must be a loopback address, such as http://127.0.0.1:11434',
    );
  }
  return {
    DATABASE_URL,
    PORT: port,
    WEB_ORIGIN: origin,
    JOB_WORKER: JOB_WORKER === 'on',
    MAIL_FROM: String(MAIL_FROM),
    ...(SMTP_URL ? { SMTP_URL: String(SMTP_URL) } : {}),
    EXPERIMENTS: EXPERIMENTS === 'on',
    REQUIRE_CONFIRMED_EMAIL: REQUIRE_CONFIRMED_EMAIL === 'on',
    ...(PDF_FONT ? { PDF_FONT: String(PDF_FONT) } : {}),
    EXPERIMENT_RUNNER: EXPERIMENT_RUNNER === 'on',
    ...(AI_URL ? { AI_URL: String(AI_URL), AI_MODEL: String(AI_MODEL) } : {}),
    ...(METRICS_TOKEN ? { METRICS_TOKEN: String(METRICS_TOKEN) } : {}),
  };
}
