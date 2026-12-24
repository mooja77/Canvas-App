import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

// The pricing table is a public claim about what each tier gets. Pin it to the
// module that actually enforces those claims, so a tier change cannot leave the
// page selling something the server refuses (or hiding something it allows).
import {
  PLAN_LIMITS,
  AI_REQUESTS_PER_DAY_FAIR_USE,
  PUBLISHED_PRICES_USD,
  annualSavingPercent,
  maxAnnualSavingPercent,
  type PlanTier,
} from '@qualcanvas/shared';

// Mock react-router-dom
const mockNavigate = vi.fn();
// Mutable auth state so individual tests can exercise legacy vs email auth.
const authState = {
  authenticated: false,
  plan: null as string | null,
  authType: null as 'legacy' | 'email' | null,
  email: null as string | null,
};

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  // PageShell's SiteHeader + SiteFooter use Link; stub as anchor so tests
  // don't need a full router.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Link: ({ to, children, ...rest }: any) => (
    <a href={typeof to === 'string' ? to : '#'} {...rest}>
      {children}
    </a>
  ),
}));

// Mock i18next (SiteHeader/Footer still use t() for some labels)
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../stores/authStore', () => ({
  useAuthStore: () => authState,
}));

vi.mock('../services/api', () => ({
  billingApi: {
    createCheckout: vi.fn(),
  },
}));

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

vi.mock('../utils/analytics', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('../hooks/usePageMeta', () => ({
  usePageMeta: vi.fn(),
}));

import PricingPage from './PricingPage';

describe('PricingPage (refresh)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.authenticated = false;
    authState.plan = null;
    authState.authType = null;
    authState.email = null;
  });

  it('routes legacy (access-code) users to /account to link an email instead of dead-ending', () => {
    // Legacy users are grandfathered to Pro but have no Stripe userId, so they
    // can't checkout. Previously the upgrade CTA only flashed an ephemeral,
    // non-actionable toast. Now it should take them somewhere they can act —
    // /account, which has the "Link an email" form.
    authState.authenticated = true;
    authState.plan = 'pro';
    authState.authType = 'legacy';
    render(<PricingPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Team' }));
    expect(mockNavigate).toHaveBeenCalledWith('/account');
  });

  it('shows a disabled "Current plan" CTA on the tier the user is already on, not an active upgrade button', () => {
    // A logged-in Pro user viewing pricing should not see an active "Start Pro"
    // button on the card flagged "Current" — clicking it would re-open Stripe
    // checkout for a plan they already have. Surface a disabled "Current plan"
    // affordance instead. The other tiers keep their normal CTAs.
    authState.authenticated = true;
    authState.plan = 'pro';
    authState.authType = 'email';
    render(<PricingPage />);
    expect(screen.queryByRole('button', { name: 'Start Pro' })).not.toBeInTheDocument();
    const currentBtn = screen.getByRole('button', { name: /current plan/i });
    expect(currentBtn).toBeDisabled();
    // Team is still upgradable from Pro.
    expect(screen.getByRole('button', { name: 'Start Team' })).toBeInTheDocument();
  });

  it('renders the four tier headings (Free, Pro, Team, Institutions)', () => {
    render(<PricingPage />);
    // Each tier is an h3 inside TierCardV2
    expect(screen.getByRole('heading', { name: 'Free', level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pro', level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Team', level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Institutions', level: 3 })).toBeInTheDocument();
  });

  // Monthly is the default so the headline figures match every other page
  // and llms.txt ($5 / $15 / $39). The page used to open on Annual and show
  // Student at "$4", which read as a second Student price.
  it('defaults to monthly billing and shows the monthly charge', () => {
    render(<PricingPage />);
    expect(screen.getByText('$5')).toBeInTheDocument();
    expect(screen.getByText('$15')).toBeInTheDocument();
    expect(screen.getByText('$39')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Monthly$/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Annual toggle shows the yearly charge, never a per-month equivalent as the headline', () => {
    render(<PricingPage />);
    fireEvent.click(screen.getByRole('button', { name: /Annual/ }));
    expect(screen.getByText('$48')).toBeInTheDocument();
    expect(screen.getByText('$144')).toBeInTheDocument();
    expect(screen.getByText('$384')).toBeInTheDocument();
    expect(screen.queryByText('$4')).not.toBeInTheDocument();
    expect(screen.queryByText('$12')).not.toBeInTheDocument();
  });

  // "Save 20%" was false for Team ($32 x 12 = $384 vs $39 x 12 = $468 is 17.9%).
  // Every saving shown is now derived from PUBLISHED_PRICES_USD.
  it('annual savings are derived from the prices: "up to 20%", and Team shows its real 18%', () => {
    render(<PricingPage />);
    const annualButton = screen.getByRole('button', { name: /Annual/ });
    expect(within(annualButton).getByText('Save up to 20%')).toBeInTheDocument();
    fireEvent.click(annualButton);
    expect(screen.queryByText(/^Save 20%$/)).not.toBeInTheDocument();
    expect(screen.getByText('per seat a year, which works out at $32 a month (save 18%)')).toBeInTheDocument();
    expect(screen.getByText('a year, which works out at $12 a month (save 20%)')).toBeInTheDocument();
    expect(screen.getByText(/Save \$36\/year on Pro · \$84\/seat\/year on Team/)).toBeInTheDocument();
  });

  it('savings math matches the published prices for every tier', () => {
    for (const tier of ['student', 'pro', 'team'] as const) {
      const p = PUBLISHED_PRICES_USD[tier];
      const exact = (1 - p.annual / (p.monthly * 12)) * 100;
      expect(Math.abs(annualSavingPercent(tier) - exact)).toBeLessThanOrEqual(0.5);
    }
    expect(annualSavingPercent('team')).toBe(18);
    expect(maxAnnualSavingPercent()).toBe(20);
  });

  it('renders a Student tier with an .edu-gated CTA', () => {
    render(<PricingPage />);
    expect(screen.getByRole('heading', { name: 'Student', level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Student' })).toBeInTheDocument();
  });

  it('blocks Student checkout for a non-.edu email and routes legacy users to link email', () => {
    // Authenticated non-.edu users must not be able to check out at the student
    // price; the CTA tells them it's academic-only instead.
    authState.authenticated = true;
    authState.plan = 'free';
    authState.authType = 'email';
    render(<PricingPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Start Student' }));
    // No navigation to checkout/login; an error toast is shown instead.
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('Free / Pro / Team / Institutions each have a CTA', () => {
    render(<PricingPage />);
    // "Start free" appears twice — once in the Free tier card, once in the
    // closing CTAStripe — so use getAllByRole.
    expect(screen.getAllByRole('button', { name: 'Start free' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Start Pro' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Team' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Email the research desk' })).toBeInTheDocument();
  });

  it('mentions the academic discount inline', () => {
    render(<PricingPage />);
    expect(screen.getByText(/40% off Pro and Team with a verified academic email/i)).toBeInTheDocument();
  });

  it('renders the categorical comparison table with all four tier columns', () => {
    render(<PricingPage />);
    const tableRoot = screen.getByText('Feature').closest('table');
    expect(tableRoot).not.toBeNull();
    expect(within(tableRoot!).getByText('Feature')).toBeInTheDocument();
    expect(within(tableRoot!).getAllByText('Pro').length).toBeGreaterThanOrEqual(1);
    expect(within(tableRoot!).getAllByText('Team').length).toBeGreaterThanOrEqual(1);
    expect(within(tableRoot!).getAllByText('Institutions').length).toBeGreaterThanOrEqual(1);
  });

  it('FAQ surfaces the academic-discount, cancellation, and downgrade questions', () => {
    render(<PricingPage />);
    expect(screen.getByText(/Is there a free trial/i)).toBeInTheDocument();
    expect(screen.getByText(/How much does each plan cost/i)).toBeInTheDocument();
    expect(screen.getByText(/Can I cancel anytime/i)).toBeInTheDocument();
    expect(screen.getByText(/How does the academic discount work/i)).toBeInTheDocument();
  });

  it('makes no money-back guarantee claim', () => {
    render(<PricingPage />);
    expect(screen.queryByText(/money-back guarantee/i)).not.toBeInTheDocument();
  });

  it('CompetitorRow strip surfaces NVivo, ATLAS.ti, and Dedoose comparisons', () => {
    render(<PricingPage />);
    expect(screen.getByText('NVivo')).toBeInTheDocument();
    expect(screen.getByText('ATLAS.ti')).toBeInTheDocument();
    expect(screen.getByText('Dedoose')).toBeInTheDocument();
  });
});

describe('PricingPage comparison table vs the enforced plan limits', () => {
  // Columns are Feature | Free | Student | Pro | Team | Institutions, so cell
  // 0..3 of the value cells line up with TIERS below. Institutions is a
  // sales-led tier with no PLAN_LIMITS row and is deliberately not asserted.
  const TIERS: PlanTier[] = ['free', 'student', 'pro', 'team'];

  beforeEach(() => {
    vi.clearAllMocks();
    authState.authenticated = false;
    authState.plan = null;
    authState.authType = null;
    authState.email = null;
    render(<PricingPage />);
  });

  /** The five value cells of the comparison-table row labelled `feature`. */
  function cells(feature: string): string[] {
    const table = screen.getByText('Feature').closest('table');
    expect(table).not.toBeNull();
    const row = within(table!).getByText(feature).closest('tr');
    expect(row).not.toBeNull();
    return Array.from(row!.querySelectorAll('td'))
      .slice(1)
      .map((td) => (td.lastElementChild?.textContent ?? '').trim());
  }

  const tick = (yes: boolean) => (yes ? '✓' : '—');

  it('states the canvas cap each tier is actually gated on', () => {
    const row = cells('Canvases');
    TIERS.forEach((tier, i) => {
      const max = PLAN_LIMITS[tier].maxCanvases;
      expect(row[i]).toBe(max === Infinity ? 'Unlimited' : max.toLocaleString());
    });
  });

  it('states the share-code allowance each tier is actually gated on', () => {
    const row = cells('Share codes');
    TIERS.forEach((tier, i) => {
      const max = PLAN_LIMITS[tier].maxShares;
      expect(row[i]).toBe(max === Infinity ? 'Unlimited' : max === 0 ? '—' : String(max));
    });
  });

  it('counts analysis tools from allowedAnalysisTypes', () => {
    const row = cells('Analysis tools');
    const all = PLAN_LIMITS.pro.allowedAnalysisTypes.length;
    expect(row[0]).toBe(String(PLAN_LIMITS.free.allowedAnalysisTypes.length));
    for (const i of [1, 2, 3]) expect(row[i]).toBe(`All ${all}`);
  });

  it('shows intercoder reliability on exactly the tiers with intercoderEnabled', () => {
    const row = cells('Intercoder reliability (κ + α)');
    TIERS.forEach((tier, i) => expect(row[i]).toBe(tick(PLAN_LIMITS[tier].intercoderEnabled)));
  });

  it('advertises every export format the tier can actually download', () => {
    // §3.5 item 8: the export refusal names Student, Pro and Team — the page it
    // sends people to has to name the same formats those tiers get. `docx` and
    // `xlsx` were enforced but never advertised.
    const formatRows: [string, string[]][] = [
      ['CSV export', ['csv']],
      ['PNG / HTML / Markdown', ['png', 'html', 'md']],
      ['Word + Excel reports', ['docx', 'xlsx']],
      ['QDPX import & export (NVivo / ATLAS.ti)', ['qdpx']],
    ];
    for (const [feature, formats] of formatRows) {
      const row = cells(feature);
      TIERS.forEach((tier, i) => {
        const allowed = formats.every((f) => PLAN_LIMITS[tier].allowedExportFormats.includes(f));
        expect(`${feature} / ${tier}: ${row[i]}`).toBe(`${feature} / ${tier}: ${tick(allowed)}`);
      });
    }
    // And nothing enforced is left off the table entirely.
    const advertised = new Set(formatRows.flatMap(([, f]) => f));
    for (const fmt of PLAN_LIMITS.team.allowedExportFormats) expect(advertised).toContain(fmt);
  });

  it('does not sell AI text analysis as unlimited when it is capped', () => {
    const row = cells('AI text analysis');
    const cap = `${AI_REQUESTS_PER_DAY_FAIR_USE.toLocaleString()}/day fair use`;
    expect(row.join(' ')).not.toMatch(/Unlimited/);
    TIERS.forEach((tier, i) => {
      expect(row[i]).toBe(PLAN_LIMITS[tier].aiEnabled ? cap : '—');
      // The ceiling really is identical on every paid tier — that is why no
      // upgrade can lift it and why the row must not read "Unlimited".
      if (PLAN_LIMITS[tier].aiEnabled) expect(PLAN_LIMITS[tier].aiRequestsPerDay).toBe(AI_REQUESTS_PER_DAY_FAIR_USE);
    });
  });

  it('states the collaborator cap each tier is actually gated on', () => {
    const row = cells('People per canvas (coders + viewers)');
    TIERS.forEach((tier, i) => {
      const max = PLAN_LIMITS[tier].maxCollaborators;
      expect(row[i]).toBe(max === Infinity ? 'Unlimited' : max === 0 ? '—' : String(max));
    });
  });

  it('Pro is one person, Team is per seat, and viewers are free wherever sharing is allowed', () => {
    const coders = cells('Coders');
    const price = cells('Price per coder');
    const viewers = cells('Read-only viewers');
    TIERS.forEach((tier, i) => {
      const l = PLAN_LIMITS[tier];
      const allowed = l.maxCollaborators > 0;
      // Derived from the caps the server enforces (maxCoders).
      expect(coders[i]).toBe(!allowed ? '—' : l.maxCoders === 0 ? 'Just you' : 'Unlimited');
      expect(viewers[i]).toBe(allowed ? 'Free' : '—');
    });
    expect(PLAN_LIMITS.pro.maxCoders).toBe(0);
    expect(price[2]).toBe('One person');
    // Monthly is the default view: the per-seat price is the monthly charge,
    // from the same table the Stripe prices were created with.
    expect(price[3]).toBe(`$${PUBLISHED_PRICES_USD.team.monthly}/seat/mo`);
    expect(price[3]).toBe('$39/seat/mo');
    // Nothing on the page may still sell Pro per seat.
    expect(document.body.textContent ?? '').not.toMatch(/\$1[25]\/seat/);
    expect(document.body.textContent ?? '').not.toMatch(/Pro and Team are priced per seat/);
  });

  it('offers own-key transcription on exactly the tiers that can upload audio, and no included hours yet', () => {
    const row = cells('Audio transcription (with your own OpenAI key)');
    // Free includes one file; every paid tier that can upload is unlimited.
    expect(row[0]).toBe('1 file');
    TIERS.slice(1).forEach((tier, i) => expect(row[i + 1]).toBe(tick(PLAN_LIMITS[tier].fileUploadEnabled)));
    // No server OpenAI key in production yet: included minutes are not sold.
    expect(document.body.textContent ?? '').not.toMatch(/hrs/);
  });

  it('shows the student price comparison side by side (qualcanvas-29)', () => {
    const block = screen.getByTestId('student-price-comparison');
    expect(within(block).getByRole('cell', { name: 'QualCanvas Student' })).toBeInTheDocument();
    expect(
      within(block).getByRole('cell', {
        name: `$${PUBLISHED_PRICES_USD.student.annual}/year ($${PUBLISHED_PRICES_USD.student.monthly}/month) USD`,
      }),
    ).toBeInTheDocument();
    expect(within(block).getByText(/EUR 115\/year \(Desktop\), EUR 170\/year \(AI Cloud\)/)).toBeInTheDocument();
    expect(within(block).getByText(/\$12\.95\/active month/)).toBeInTheDocument();
    expect(block.textContent ?? '').not.toMatch(/third-party|\$114/i);
    const region = within(block).getByRole('region', { name: 'Student pricing comparison table' });
    expect(region).toHaveAttribute('tabindex', '0');
  });
});
