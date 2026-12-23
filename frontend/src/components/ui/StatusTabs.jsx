import './StatusTabs.css';

/*
 * A list's groups with their counts. `tabs` is [{ key, label, count, urgent }];
 * `urgent` marks a group that is waiting on the reader.
 */
export default function StatusTabs({ label, tabs, value, onChange }) {
  return <div className="status-tabs" role="tablist" aria-label={label}>
    {tabs.map(tab => <button key={tab.key} type="button" role="tab" aria-selected={tab.key === value} onClick={() => onChange(tab.key)}
      aria-label={tab.count == null ? tab.label : `${tab.label} (${tab.count})`}
      className={tab.count === 0 ? 'is-empty' : tab.urgent ? 'needs-work' : undefined}>
      {tab.label}{tab.count != null && <span>{tab.count}</span>}
    </button>)}
  </div>;
}
