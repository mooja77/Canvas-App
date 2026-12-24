import { prisma } from '../lib/prisma.js';

/**
 * Generate an HTML report for a user's canvas activity.
 * If canvasId is provided, report is scoped to that canvas.
 * Otherwise, aggregates across all user canvases.
 */
export async function generateReport(
  userId: string,
  canvasId?: string | null,
  periodDays: number = 7,
): Promise<{ html: string; subject: string }> {
  const since = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    // The legacy DashboardAccess row (if this account was linked from an
    // access code) is part of how the user's canvases are scoped — see below.
    select: { name: true, email: true, dashboardAccess: { select: { id: true } } },
  });

  if (!user) {
    return { html: '<p>User not found</p>', subject: 'QualCanvas Report' };
  }

  // Scope canvases exactly as GET /canvas does: owned via userId, owned via the
  // legacy DashboardAccess row (those canvases carry a NULL userId), or shared
  // with the user as a collaborator. Scoping by userId alone silently dropped
  // the latter two, so users whose canvases are plainly listed in the UI got a
  // 200 with "No canvas activity this period" — a missing-data bug reported as
  // a success.
  const visibleToUser = {
    OR: [
      { userId },
      { collaborators: { some: { userId } } },
      ...(user.dashboardAccess ? [{ dashboardAccessId: user.dashboardAccess.id }] : []),
    ],
  };
  const canvasWhere = canvasId ? { id: canvasId, ...visibleToUser } : visibleToUser;

  const canvases = await prisma.codingCanvas.findMany({
    where: { ...canvasWhere, deletedAt: null },
    select: {
      // Editable titles and In Vivo codes can contain participant quotes.
      id: true,
      _count: { select: { codings: true, collaborators: true } },
    },
  });

  const recentCountRows =
    canvases.length > 0
      ? await prisma.canvasTextCoding.groupBy({
          by: ['canvasId'],
          where: {
            canvasId: { in: canvases.map((canvas) => canvas.id) },
            createdAt: { gte: since },
          },
          _count: { _all: true },
        })
      : [];
  const recentCountByCanvas = new Map(recentCountRows.map((row) => [row.canvasId, row._count._all]));

  const periodLabel = periodDays === 1 ? 'Daily' : periodDays === 7 ? 'Weekly' : 'Monthly';
  const subject = `Your QualCanvas ${periodLabel.toLowerCase()} summary — ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;

  const canvasSections = canvases
    .map(
      ({ id, _count }) => `
    <div style="margin-bottom:24px;padding:16px;border:1px solid #e5e7eb;border-radius:8px;">
      <div style="display:flex;gap:24px;margin-bottom:12px;">
        <div style="text-align:center;">
          <div style="font-size:24px;font-weight:bold;color:#1d4ed8;">${recentCountByCanvas.get(id) ?? 0}</div>
          <div style="font-size:12px;color:#4b5563;">New Codings</div>
        </div>
        <div style="text-align:center;">
          <div style="font-size:24px;font-weight:bold;color:#047857;">${_count.codings}</div>
          <div style="font-size:12px;color:#6b7280;">Total Codings</div>
        </div>
        <div style="text-align:center;">
          <div style="font-size:24px;font-weight:bold;color:#6d28d9;">${_count.collaborators}</div>
          <div style="font-size:12px;color:#6b7280;">Collaborators</div>
        </div>
      </div>
      <p style="margin:12px 0 0;font-size:13px;"><a href="${escapeHtml(appLink(`/canvas/${id}`))}" style="color:#1d4ed8;text-decoration:underline;">Open this canvas in QualCanvas</a></p>
    </div>
  `,
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#f9fafb;">
  <div style="text-align:center;margin-bottom:24px;">
    <h1 style="margin:0;font-size:22px;color:#1f2937;">QualCanvas ${periodLabel} Report</h1>
    <p style="margin:4px 0 0;font-size:13px;color:#6b7280;">
      Hi ${escapeHtml(user.name)}, here is your ${periodLabel.toLowerCase()} coding summary for the past ${periodDays} day${periodDays > 1 ? 's' : ''}.
    </p>
    <p style="margin:16px 0 0;"><a href="${escapeHtml(appLink('/canvas'))}" style="display:inline-block;padding:10px 20px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600;">Open QualCanvas</a></p>
  </div>
  ${canvases.length > 0 ? canvasSections : '<p style="text-align:center;color:#6b7280;">No canvas activity this period.</p>'}
  <p style="text-align:center;font-size:13px;color:#374151;">Your interview text stays in the app. <a href="${escapeHtml(appLink('/'))}" style="color:#1d4ed8;text-decoration:underline;">Open QualCanvas</a> to read it.</p>
  <div style="text-align:center;margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;">
    <p style="font-size:11px;color:#6b7280;">
      This report was generated by QualCanvas. You can manage your report settings in your account.
    </p>
  </div>
</body>
</html>`;

  return { html, subject };
}

function appLink(path: string): string {
  const base = (process.env.APP_URL || 'https://qualcanvas.com').replace(/\/$/, '');
  return `${base}${path}`;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
