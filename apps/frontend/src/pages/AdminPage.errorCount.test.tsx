import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { mockGetDashboard } = vi.hoisted(() => ({
  mockGetDashboard: vi.fn(),
}));

vi.mock('../services/api', () => ({
  adminApi: {
    getDashboard: mockGetDashboard,
  },
}));

vi.mock('recharts', () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Stub,
    PieChart: Stub,
    Pie: Stub,
    Cell: Stub,
    Tooltip: Stub,
    Legend: Stub,
    BarChart: Stub,
    Bar: Stub,
    LineChart: Stub,
    Line: Stub,
    AreaChart: Stub,
    Area: Stub,
    XAxis: Stub,
    YAxis: Stub,
    CartesianGrid: Stub,
  };
});

import { DashboardTab } from './AdminPage';

const baseDashboard = {
  totalUsers: 10,
  activeUsers: 5,
  newSignups7d: 2,
  mrr: 100,
  planDistribution: {},
  signupTrend: [],
  activeUsersTrend: [],
  aiUsage: { totalRequests: 0, totalCost: 0 },
  revenueByPlan: [],
};

describe('DashboardTab error count plural', () => {
  it('shows singular "1 error" when errorCount24h is 1', async () => {
    mockGetDashboard.mockResolvedValueOnce({
      data: { success: true, data: { ...baseDashboard, errorCount24h: 1 } },
    });
    render(<DashboardTab adminKey="k" />);
    expect(await screen.findByText('1 error')).toBeInTheDocument();
  });

  it('shows plural "2 errors" when errorCount24h is 2', async () => {
    mockGetDashboard.mockResolvedValueOnce({
      data: { success: true, data: { ...baseDashboard, errorCount24h: 2 } },
    });
    render(<DashboardTab adminKey="k" />);
    expect(await screen.findByText('2 errors')).toBeInTheDocument();
  });
});
