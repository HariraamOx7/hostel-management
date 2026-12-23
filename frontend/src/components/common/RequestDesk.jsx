import React from 'react';
import moment from 'moment';
import WorkspaceContextHeader from './WorkspaceContextHeader';
import StatusTabs from '../ui/StatusTabs';
import StudentNameLink from '../warden/StudentNameLink';
import './RequestDesk.css';

/* The shared frame for a request queue: heading, status tabs, then one register. */
export default function RequestDesk({ title, description, scope, tabsLabel, tabs, tab, onTab, children }) {
  return (
    <div className="module-page request-desk">
      <WorkspaceContextHeader title={title} description={description} scope={scope} headingAs="h1" />
      <section className="request-desk-panel" aria-label={title}>
        <StatusTabs label={tabsLabel} tabs={tabs} value={tab} onChange={onTab} />
        {children}
      </section>
    </div>
  );
}

const initials = name => String(name || '?').replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();

/* Who the request is from. The record is identified before anything can be done to it. */
export function RequestPerson({ studentId, name, meta }) {
  return (
    <div className="request-person">
      <span className="request-person-mark" aria-hidden="true">{initials(name)}</span>
      <div>
        <strong><StudentNameLink studentId={studentId}>{name}</StudentNameLink></strong>
        {meta && <small>{meta}</small>}
      </div>
    </div>
  );
}

/* How long a request has been waiting. A week or more is called out. */
export function Waiting({ since }) {
  const days = Math.max(0, moment().startOf('day').diff(moment(since).startOf('day'), 'days'));
  return (
    <span className={days >= 7 ? 'request-wait is-long' : 'request-wait'} title={`Since ${moment(since).format('D MMM YYYY')}`}>
      {days === 0 ? <strong>Today</strong> : <><strong>{days}</strong> {days === 1 ? 'day' : 'days'}</>}
    </span>
  );
}
