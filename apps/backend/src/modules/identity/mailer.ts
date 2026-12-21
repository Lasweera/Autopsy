import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from '../../config/env.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/**
 * Sends mail through the SMTP server named in `SMTP_URL`. With none set, the
 * message is written to the server log instead, which is for local use only.
 */
@Injectable()
export class Mailer {
  private readonly logger = new Logger('Mail');
  private readonly transport?: Transporter;
  private readonly from: string;

  constructor(config: ConfigService<Env, true>) {
    const url = config.get('SMTP_URL', { infer: true });
    this.transport = url ? createTransport(url) : undefined;
    this.from = config.get('MAIL_FROM', { infer: true });
  }

  async send(mail: Mail) {
    if (!this.transport) {
      this.logger.warn(
        `No SMTP_URL is set, so this is only logged. To ${mail.to}: ${mail.subject}\n${mail.text}`,
      );
      return;
    }
    await this.transport.sendMail({ from: this.from, ...mail });
  }
}
