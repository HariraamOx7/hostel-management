import React from 'react';
import './PageHint.css';

/* One line a person needs every time, with the long explanation on demand. */
export default function PageHint({ children, more, moreLabel = 'How this works' }) {
  return <div className="page-hint">
    <p>{children}</p>
    {more && <details><summary>{moreLabel}</summary><div>{more}</div></details>}
  </div>;
}
