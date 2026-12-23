import React from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import '../ReportPreview.css';

/* The one collapsible "Filters & sorting" shell. Callers provide the controls. */
export default function FilterPanel({ title = 'Filters & sorting', activeCount = 0, className, children }) {
  return (
    <details className={['report-filter-panel', className].filter(Boolean).join(' ')}><summary>
      <span className="report-filter-heading"><SlidersHorizontal size={15} aria-hidden="true" /><span>{title}</span>
        {activeCount > 0 && <span className="report-active-count">{activeCount} active</span>}</span>
      <ChevronDown size={16} className="report-filter-chevron" aria-hidden="true" />
    </summary>
      {children}
    </details>
  );
}
