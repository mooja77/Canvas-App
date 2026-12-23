import nodemailer from 'nodemailer';
import { renderEmailWithJmsFooter, type EmailFooterOptions } from './emailFooter.js';
import { verificationLinkExpiryLabel } from './trialConfirmCore.js';

const smtpHost = process.env.SMTP_HOST;
const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 465;
const smtpUser = process.env.SMTP_USER;
const smtpPass = process.env.SMTP_PASS;
const smtpFrom = process.env.SMTP_FROM || 'QualCanvas <noreply@example.com>';
const resendApiKey = process.env.RESEND_API_KEY;

const isSmtpConfigured = !!(smtpHost && smtpUser && smtpPass);
const isResendConfigured = !!resendApiKey;

export interface EmailSendResult {
  accepted: boolean;
  provider: 'resend' | 'smtp' | 'development' | 'none';
  messageId?: string;
  error?: string;
}

export interface EmailSendOptions {
  headers?: Record<string, string>;
  tags?: Array<{ name: string; value: string }>;
  idempotencyKey?: string;
  footer?: EmailFooterOptions;
}

function getTransporter() {
  if (!isSmtpConfigured) return null;

  return nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    disableFileAccess: true,
    disableUrlAccess: true,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });
}

/**
 * Send an email via Resend HTTP API (preferred) or SMTP.
 * Returns success in local development when neither is configured, but never
 * logs message bodies and fails closed in production.
 */
export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const result = await sendEmailWithResult(to, subject, html);
  return result.accepted;
}

/**
 * Send an email while preserving the distinction between provider acceptance
 * and provider-confirmed delivery. Lifecycle callers persist this result and
 * may later join a provider webhook to mark delivered/bounced/complained.
 */
export async function sendEmailWithResult(
  to: string,
  subject: string,
  html: string,
  options: EmailSendOptions = {},
): Promise<EmailSendResult> {
  const rendered = renderEmailWithJmsFooter(html, options.footer);
  // Prefer Resend HTTP API (avoids SMTP port blocking on some hosts)
  if (isResendConfigured) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
          ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: smtpFrom,
          to,
          subject,
          html: rendered.html,
          text: rendered.text,
          headers: options.headers,
          tags: options.tags,
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        console.error('[Email] Resend API error:', res.status, body);
        return { accepted: false, provider: 'resend', error: `HTTP ${res.status}` };
      }
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      return { accepted: true, provider: 'resend', messageId: body.id };
    } catch (err) {
      console.error('[Email] Resend API request failed:', err);
      return { accepted: false, provider: 'resend', error: (err as Error).message };
    }
  }

  // Fall back to SMTP
  const transporter = getTransporter();

  if (!transporter) {
    // Verification and reset bodies contain bearer links. Never write them to
    // logs, even in development. A production instance without an email
    // provider must fail closed so callers do not report a message as sent.
    console.warn(`[Email] Not configured; message not sent (to=${to}, subject=${subject})`);
    return process.env.NODE_ENV !== 'production'
      ? { accepted: true, provider: 'development' }
      : { accepted: false, provider: 'none', error: 'Email provider is not configured' };
  }

  try {
    const info = await transporter.sendMail({
      from: smtpFrom,
      to,
      subject,
      html: rendered.html,
      text: rendered.text,
      headers: options.headers,
    });
    return { accepted: true, provider: 'smtp', messageId: info.messageId };
  } catch (err) {
    console.error('[Email] SMTP failed:', err);
    return { accepted: false, provider: 'smtp', error: (err as Error).message };
  }
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const VERIFY_LINK_LIFETIME_HOURS = 24;
export const RESET_LINK_LIFETIME_HOURS = 1;

function renderEmailShell(
  heading: string,
  bodyHtml: string,
  buttonLabel: string,
  linkUrl: string,
  noteHtml: string,
): string {
  const safeUrl = escapeHtml(linkUrl);
  const safeHeading = escapeHtml(heading);
  const safeButtonLabel = escapeHtml(buttonLabel);

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f4f4f7; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width: 100%; background-color: #f4f4f7; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width: 100%; max-width: 600px; background-color: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08);">
          <!-- Header -->
          <tr>
            <td style="background-color: #4f46e5; padding: 28px 24px; text-align: center;">
              <h1 style="margin: 0; color: #ffffff; font-size: 24px; font-weight: 600;">QualCanvas</h1>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding: 28px 24px;">
              <h2 style="margin: 0 0 16px; color: #1a1a2e; font-size: 20px; font-weight: 600;">${safeHeading}</h2>
              <p style="margin: 0 0 20px; color: #4a4a68; font-size: 15px; line-height: 1.6;">
                ${bodyHtml}
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 24px 0;">
                <tr>
                  <td align="center" bgcolor="#4f46e5" style="border-radius: 6px; background-color: #4f46e5; mso-padding-alt: 13px 28px;">
                    <a href="${safeUrl}" target="_blank" style="display: inline-block; padding: 13px 28px; color: #ffffff; text-decoration: none; font-size: 15px; line-height: 20px; font-weight: 600; border-radius: 6px;">${safeButtonLabel}</a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 8px; color: #4a4a68; font-size: 14px; line-height: 1.6;">
                If the button does not work, copy and paste this link into your browser:
              </p>
              <p style="margin: 0 0 24px; word-break: break-all; color: #4f46e5; font-size: 13px; line-height: 1.5;">${safeUrl}</p>
              <hr style="border: none; border-top: 1px solid #e8e8ed; margin: 24px 0;" />
              <p style="margin: 0; color: #64748b; font-size: 13px; line-height: 1.6;">
                ${noteHtml}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();
}

export function renderVerificationEmailHtml(verifyLink: string): string {
  return renderEmailShell(
    'Confirm your email',
    `Press the button below to confirm your email for QualCanvas. The page shows when the account was created and asks whether it was you. This link lasts <strong>${verificationLinkExpiryLabel()}</strong>.`,
    'Confirm email',
    verifyLink,
    'If this link no longer works, sign in and press Resend verification in Account. If you did not create a QualCanvas account, open the link and choose "No, this wasn\'t me" to lock that account.',
  );
}

/**
 * Send an email verification email with a branded HTML template.
 * Uses the shared delivery boundary when email is not configured.
 */
export async function sendVerificationEmail(to: string, verifyLink: string): Promise<boolean> {
  const subject = 'Verify your QualCanvas email';
  const html = renderVerificationEmailHtml(verifyLink);
  return sendEmail(to, subject, html);
}

export function renderPasswordResetEmailHtml(resetLink: string): string {
  return renderEmailShell(
    'Reset your password',
    `Press the button below to choose a new password for your QualCanvas account. This link lasts <strong>${RESET_LINK_LIFETIME_HOURS} hour</strong>.`,
    'Reset password',
    resetLink,
    'If this link no longer works, open Forgot password and we will send a new one. If you did not ask to reset your password, you can leave this email alone and your password will stay the same.',
  );
}

/**
 * Send a password reset email with a branded HTML template.
 * Uses the shared delivery boundary when email is not configured.
 */
export async function sendPasswordResetEmail(to: string, resetLink: string): Promise<boolean> {
  const subject = 'Reset your QualCanvas password';
  const html = renderPasswordResetEmailHtml(resetLink);
  return sendEmail(to, subject, html);
}

export function renderTeamInviteEmailHtml(teamName: string, loginLink: string): string {
  const safeTeamName = escapeHtml(teamName);
  return renderEmailShell(
    'Team invitation',
    `You have been added to <strong>${safeTeamName}</strong> on QualCanvas. Sign in to view and work with your team's canvases.`,
    'Sign in',
    loginLink,
    'If you cannot sign in, open Forgot password on the sign-in page. If you were not expecting this invite, you can leave this email alone.',
  );
}

/**
 * Send a team invitation email with a branded HTML template.
 * Uses the shared delivery boundary when email is not configured.
 */
export async function sendTeamInviteEmail(to: string, teamName: string, loginLink: string): Promise<boolean> {
  const subject = `You've been invited to join "${teamName}" on QualCanvas`;
  const html = renderTeamInviteEmailHtml(teamName, loginLink);
  return sendEmail(to, subject, html);
}
