import nodemailer from 'nodemailer';
import { env } from '@/lib/config';
import type { CompanyId } from '@/types/budget';

/** Cuenta de Gmail con la que cada empresa manda sus correos. */
export interface CompanyMailConfig {
  user: string;
  pass: string;
  fromName: string;
  replyTo: string;
}

/** `null` si faltan las credenciales de esa empresa. */
export function getCompanyMailConfig(companyId: CompanyId): CompanyMailConfig | null {
  if (companyId === 'bemec') {
    const user = env.GMAIL_USER_BEMEC;
    const pass = env.GMAIL_PASS_BEMEC;
    if (!user || !pass) return null;
    return {
      user,
      pass,
      fromName: 'BEMEC - Cotizaciones',
      replyTo: env.GMAIL_REPLY_BEMEC ?? 'eagustin@bemec.ar',
    };
  }
  const user = env.GMAIL_USER_BAMORE;
  const pass = env.GMAIL_PASS_BAMORE;
  if (!user || !pass) return null;
  return {
    user,
    pass,
    fromName: 'BAMORE S.R.L. - Cotizaciones',
    replyTo: env.GMAIL_REPLY_BAMORE ?? 'ventas@bamore.com.ar',
  };
}

/** Transporte SMTP de Gmail (STARTTLS, contraseña de aplicación). */
export function createCompanyTransport(config: CompanyMailConfig) {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 587,
    secure: false, // STARTTLS
    auth: {
      user: config.user,
      pass: config.pass, // Contraseña de aplicación
    },
  });
}
