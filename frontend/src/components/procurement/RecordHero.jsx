import React from 'react';
import { Link } from 'react-router-dom';
import StatusBadge from '../ui/StatusBadge';
import './RecordHero.css';

// The top of a record: the one figure it is opened for, what to do next, and where it sits on the way
// from a requirement to its payment.
export default function RecordHero({ label, figure, figureNote, title, meta, status, tone = 'neutral', actions, journey, tinted }) {
  return <section className={tinted ? 'record-hero is-tinted' : 'record-hero'} aria-label={label}>
    <div className="record-hero-top">
      <p className="record-hero-figure"><strong>{figure}</strong><span>{figureNote}</span></p>
      <div className="record-hero-text">
        <StatusBadge dot tone={tone}>{status}</StatusBadge>
        <h2>{title}</h2>
        {meta && <p>{meta}</p>}
      </div>
      {actions && <div className="record-hero-actions">{actions}</div>}
    </div>
    {journey && <Journey steps={journey}/>}
  </section>;
}

// Each step is done, current or still to come. A step with a record behind it links there.
export function Journey({ steps }) {
  return <nav aria-label="Procurement trail"><ol className="journey">
    {steps.map(step => <li key={step.label} className={'is-' + step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
      <span>{step.label}</span>
      {step.to ? <Link to={step.to}>{step.value}</Link> : <strong>{step.value || 'Not yet'}</strong>}
    </li>)}
  </ol></nav>;
}

// List groups drawn as one strip of lanes: how many are in each, and what they add up to.
export function Lanes({ label, value, onChange, tabs }) {
  return <div className="lanes" role="tablist" aria-label={label}>
    {tabs.map(tab => <button key={tab.key} type="button" role="tab" aria-selected={tab.key === value}
      aria-label={`${tab.label} (${tab.count})`} className={tab.urgent && tab.count ? 'needs-work' : undefined} onClick={() => onChange(tab.key)}>
      <span>{tab.label}</span>
      <strong>{tab.count}</strong>
      <small>{tab.caption || ' '}</small>
    </button>)}
  </div>;
}
