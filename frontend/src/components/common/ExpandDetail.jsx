import React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import './ExpandDetail.css';

/*
 * The expanded row used across register tables:
 *
 *   <Table expandable={expandDetail(row => (
 *     <ExpandDetail title="..." meta={[{ label, value }]}>
 *       <ExpandSection title="Items" count={2}><Table ... /></ExpandSection>
 *       <ExpandTotals items={[{ label, value }]} total={{ label, value }} />
 *     </ExpandDetail>
 *   ))} />
 */

/** Ant Design `expandable` config: chevron toggle plus the padding the panel expects. */
export function expandDetail(render, options = {}) {
  return {
    columnWidth: 56,
    // Pinning the toggle column keeps the panel at the visible width when the table scrolls sideways.
    fixed: 'left',
    // The whole row toggles; the chevron stays as the keyboard and screen reader control.
    expandRowByClick: true,
    expandedRowClassName: 'expand-detail-row',
    expandedRowRender: render,
    expandIcon: ({ expanded, expandable, record, onExpand }) => expandable === false ? null : (
      <button type="button" className="expand-detail-toggle" aria-expanded={expanded}
        aria-label={expanded ? 'Collapse row' : 'Expand row'}
        onClick={event => { event.stopPropagation(); onExpand(record, event); }}>
        {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
      </button>
    ),
    ...options,
  };
}

export default function ExpandDetail({ title, meta = [], children }) {
  return (
    <div className="expand-detail">
      <header className="expand-detail-head">
        <h3>{title}</h3>
        {meta.length > 0 && (
          <dl>
            {meta.map(entry => <div key={entry.label}><dt>{entry.label}:</dt><dd>{entry.value}</dd></div>)}
          </dl>
        )}
      </header>
      {children}
    </div>
  );
}

export function ExpandSection({ title, count, children }) {
  return (
    <section className="expand-detail-section">
      <h4>{title}{count != null && ` (${count})`}</h4>
      {children}
    </section>
  );
}

export function ExpandTotals({ items = [], total }) {
  return (
    <dl className="expand-detail-totals">
      {items.map(entry => <div key={entry.label}><dt>{entry.label}:</dt><dd>{entry.value}</dd></div>)}
      {total && <div className="expand-detail-grand"><dt>{total.label}:</dt><dd>{total.value}</dd></div>}
    </dl>
  );
}
