import nodemailer, { type Transporter } from 'nodemailer';
import type { Config } from '../config.js';

export interface Mail { to: string; subject: string; text: string }
export interface Mailer { send(mail: Mail): Promise<void> }

// Development driver: prints the email to the log instead of sending it.
// The log would contain live reset links, so never use it with real users.
export class LogMailer implements Mailer {
  constructor(private log: (obj: object, msg: string) => void) {}
  async send(mail: Mail): Promise<void> {
    this.log({ to: mail.to, subject: mail.subject, body: mail.text }, 'email (MAIL_DRIVER=log, not actually sent)');
  }
}

// Sends through any SMTP server. Locally that is Mailpit (a test inbox); in production it is a real
// provider such as AWS SES, Brevo or Resend. The code is the same, only the settings change.
export class SmtpMailer implements Mailer {
  constructor(private transport: Transporter, private from: string) {}
  async send(mail: Mail): Promise<void> {
    await this.transport.sendMail({ from: this.from, to: mail.to, subject: mail.subject, text: mail.text });
  }
}

export function createMailer(config: Config): Mailer {
  if (config.MAIL_DRIVER === 'smtp') {
    const transport = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS ?? '' } : undefined,
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
    return new SmtpMailer(transport, config.MAIL_FROM);
  }
  return new LogMailer((obj, msg) => console.log(JSON.stringify({ level: 30, time: Date.now(), msg, ...obj })));
}
