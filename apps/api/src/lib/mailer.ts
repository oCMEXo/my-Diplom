import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../env.js";
import { logger } from "./logger.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export const testOutbox: Mail[] = [];

let transport: Transporter | null | undefined;

function getTransport() {
  if (transport === undefined) transport = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;
  return transport;
}

export function mailConfigured() {
  return Boolean(env.SMTP_URL) || env.NODE_ENV !== "production";
}

export async function sendMail(mail: Mail) {
  if (env.NODE_ENV === "test") {
    testOutbox.push(mail);
    return;
  }
  const smtp = getTransport();
  if (!smtp) {
    if (env.NODE_ENV === "development") logger.info({ to: mail.to, subject: mail.subject, text: mail.text }, "mail not sent: SMTP_URL is not set");
    else logger.warn({ to: mail.to.replace(/^.*@/, "*@") }, "mail not sent: SMTP_URL is not set");
    return;
  }
  try {
    await smtp.sendMail({ from: env.MAIL_FROM, ...mail });
  } catch (error) {
    logger.error({ err: error }, "mail sending failed");
  }
}
