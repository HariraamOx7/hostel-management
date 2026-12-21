import React from 'react';
import './ActionFooter.css';

// Sticky bar for full-page forms: what will happen, the first thing still blocking it, then the actions.
export default function ActionFooter({ summary, problem, children }) {
  return <div className="proc-action-footer" role="region" aria-label="Actions">
    <div className="proc-action-footer-text">
      {summary && <strong>{summary}</strong>}
      {problem && <span role="status">{problem}</span>}
    </div>
    <div className="proc-action-footer-buttons">{children}</div>
  </div>;
}
