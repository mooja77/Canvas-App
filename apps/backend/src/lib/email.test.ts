import { describe, it, expect } from 'vitest';
import {
  renderPasswordResetEmailHtml,
  renderTeamInviteEmailHtml,
  renderVerificationEmailHtml,
  RESET_LINK_LIFETIME_HOURS,
  VERIFY_LINK_LIFETIME_HOURS,
} from './email.js';
import { renderEmailWithJmsFooter } from './emailFooter.js';

describe('account email templates', () => {
  it('renders a responsive verification email with button, plain URL, 24-hour lifetime, and recovery step', () => {
    const link = 'https://qualcanvas.com/verify-email#token=abc&email=user%40example.com';
    const html = renderVerificationEmailHtml(link);
    const { text } = renderEmailWithJmsFooter(html);

    expect(html).not.toContain('width="600"');
    expect(html).toContain('max-width: 600px');
    expect(html).toContain('min-height: 44px');
    expect(html).toContain('QualCanvas');
    expect(html).toContain('Confirm email');
    expect(html).toContain(`${VERIFY_LINK_LIFETIME_HOURS} hours`);
    expect(html).toContain('Resend verification');
    expect(html).toContain('https://qualcanvas.com/verify-email#token=abc&amp;email=user%40example.com');
    expect(text).toContain(link);
    expect(text).toContain(`${VERIFY_LINK_LIFETIME_HOURS} hours`);
    expect(html.toLowerCase()).not.toContain('safely ignore');
    expect(html.toLowerCase()).not.toContain('automated message');
    expect(html.toLowerCase()).not.toContain('do not reply');
    expect(html).not.toContain('—');
  });

  it('renders a responsive password reset email with button, plain URL, 1-hour lifetime, and recovery step', () => {
    const link = 'https://qualcanvas.com/reset-password#token=xyz&email=user%40example.com';
    const html = renderPasswordResetEmailHtml(link);
    const { text } = renderEmailWithJmsFooter(html);

    expect(html).not.toContain('width="600"');
    expect(html).toContain('max-width: 600px');
    expect(html).toContain('min-height: 44px');
    expect(html).toContain('Reset password');
    expect(html).toContain(`${RESET_LINK_LIFETIME_HOURS} hour`);
    expect(html).toContain('Forgot password');
    expect(html).toContain('https://qualcanvas.com/reset-password#token=xyz&amp;email=user%40example.com');
    expect(text).toContain(link);
    expect(html.toLowerCase()).not.toContain('safely ignore');
    expect(html).not.toContain('—');
  });

  it('renders a responsive team invite email with escaped team name, plain URL, no expiry claim, and recovery step', () => {
    const link = 'https://qualcanvas.com/login';
    const html = renderTeamInviteEmailHtml('<script>alert("x")</script> & Lab', link);
    const { text } = renderEmailWithJmsFooter(html);

    expect(html).not.toContain('width="600"');
    expect(html).toContain('max-width: 600px');
    expect(html).toContain('min-height: 44px');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Lab');
    expect(html).not.toContain('<script>');
    expect(html).toContain(link);
    expect(html).toContain('ask the person who invited you to send it again');
    expect(text).toContain(link);
    expect(html.toLowerCase()).not.toContain('shared resources');
    expect(html.toLowerCase()).not.toContain('safely ignore');
    expect(html.toLowerCase()).not.toContain('expire');
    expect(html.toLowerCase()).not.toContain('lasts ');
    expect(html).not.toContain('—');
  });
});
