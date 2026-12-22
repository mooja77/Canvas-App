import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ComparisonTable from './ComparisonTable';
import PullQuote from './PullQuote';

afterEach(() => {
  cleanup();
});

describe('ComparisonTable', () => {
  it('renders em-dash and en-dash placeholder cells as plain accessible No labels', () => {
    render(
      <ComparisonTable
        columns={['Feature', 'Free', 'Pro']}
        groups={[
          {
            heading: 'Collaboration',
            rows: [
              { feature: 'Intercoder reliability', values: ['—', '–'] },
              { feature: 'Projects', values: ['3', 'Unlimited'] },
            ],
          },
        ]}
      />,
    );

    const noLabels = screen.getAllByLabelText('Not included');
    expect(noLabels).toHaveLength(2);
    noLabels.forEach((el) => {
      expect(el.textContent).toBe('No');
    });
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Unlimited')).toBeTruthy();
    expect(screen.queryByText('—')).toBeNull();
    expect(screen.queryByText('–')).toBeNull();
  });
});

describe('PullQuote', () => {
  it('renders attribution without a leading em-dash', () => {
    render(<PullQuote attribution="Charmaz, 2014">Sample quote text.</PullQuote>);
    const caption = screen.getByText('Charmaz, 2014');
    expect(caption.textContent).toBe('Charmaz, 2014');
    expect(caption.textContent).not.toContain('—');
  });
});
