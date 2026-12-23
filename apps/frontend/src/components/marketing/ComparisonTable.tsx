import { ReactNode } from 'react';

export interface ComparisonGroup {
  /** Group heading shown as a row spanning all columns. */
  heading: string;
  rows: ComparisonRow[];
}

export interface ComparisonRow {
  feature: string;
  /** One entry per column. ReactNode so callers can pass numbers, strings, or icons. */
  values: ReactNode[];
}

interface ComparisonTableProps {
  /** Column headers, including the leading "Feature" column label. */
  columns: ReactNode[];
  groups: ComparisonGroup[];
  className?: string;
}

/**
 * Categorical (not binary) feature comparison table per
 * docs/refresh/06-pages/02-pricing.md §6.2.
 *
 * Replaces the legacy checkmark grid. Cells take numbers or short text
 * ("Unlimited", "50K words", "5") so readers can compare quantities, not
 * just yes/no. Mobile reflow is a stacked variant the caller can swap to.
 */
export default function ComparisonTable({ columns, groups, className = '' }: ComparisonTableProps) {
  const planLabels = columns.slice(1);
  return (
    // Focusable + labelled so keyboard users can scroll the table sideways on
    // narrow screens (axe scrollable-region-focusable).
    <div className={`overflow-x-auto ${className}`} tabIndex={0} role="region" aria-label="Plan comparison table">
      <table className="block w-full text-sm sm:table">
        <thead className="sr-only sm:not-sr-only">
          <tr className="border-b border-gray-200 dark:border-gray-800">
            {columns.map((col, idx) => (
              <th
                key={idx}
                scope="col"
                className={`py-3 px-4 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 ${
                  idx === 0 ? 'text-left' : 'text-center'
                }`}
              >
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="block sm:table-row-group">
          {groups.map((group) => (
            <Group key={group.heading} group={group} columnCount={columns.length} planLabels={planLabels} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Group({
  group,
  columnCount,
  planLabels,
}: {
  group: ComparisonGroup;
  columnCount: number;
  planLabels: ReactNode[];
}) {
  return (
    <>
      <tr className="block sm:table-row">
        <td
          colSpan={columnCount}
          className="block sm:table-cell bg-gray-50/60 dark:bg-gray-800/40 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 border-y border-gray-200/60 dark:border-gray-800/60"
        >
          {group.heading}
        </td>
      </tr>
      {group.rows.map((row, idx) => (
        <tr
          key={idx}
          className="block rounded-lg border border-gray-100 dark:border-gray-800 my-2 p-3 sm:my-0 sm:p-0 sm:rounded-none sm:border-0 sm:border-b sm:border-gray-100 sm:dark:border-gray-900 sm:table-row"
        >
          <td className="block sm:table-cell pb-2 sm:py-3 sm:px-4 text-gray-800 dark:text-gray-200 font-medium">
            {row.feature}
          </td>
          {row.values.map((value, vidx) => (
            <td
              key={vidx}
              className="flex items-center justify-between gap-2 py-1 text-right text-gray-600 dark:text-gray-400 sm:table-cell sm:py-3 sm:px-4 sm:text-center"
            >
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400 sm:hidden">{planLabels[vidx]}</span>
              <span>{value}</span>
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
