import React from 'react';

export default function WorkspaceToolbar({ children, label, className = '' }) {
  return <div role={label ? 'group' : undefined} aria-label={label} className={`workspace-toolbar ${className}`}>{children}</div>;
}
