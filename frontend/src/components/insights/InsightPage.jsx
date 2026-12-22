import { useCallback, useEffect, useState } from 'react';
import { Button, Input, Select } from 'antd';
import { Link, useLocation } from 'react-router-dom';
import api from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import { apiPermission } from '../../../../shared/permissionRoutes.js';
import confirmAction from '../common/confirmAction';
import { message } from '../common/workspaceFeedback';
import DataTable from '../ui/DataTable';
import EmptyState from '../ui/EmptyState';
import Metric from '../ui/Metric';
import PageHeader from '../ui/PageHeader';
import Panel from '../ui/Panel';
import StatusBadge from '../ui/StatusBadge';
import './insights.css';

const isObject = value => value !== null && typeof value === 'object';
const sortValue = value => isObject(value) ? value.sort ?? value.text : value;
const searchText = row => Object.values(row).flatMap(value => isObject(value) && !Array.isArray(value) ? [value.text, value.sub] : [value]).join(' ').toLowerCase();

function Cell({ value }) {
  if (value === null || value === undefined) return '—';
  if (!isObject(value)) return value;
  if (value.tone) return <StatusBadge tone={value.tone}>{value.text}</StatusBadge>;
  if (value.href) return <a href={value.href}>{value.text}</a>;
  return <>{value.text}{value.sub && <small>{value.sub}</small>}</>;
}

// A link may carry its own query. Keep it apart from the path, and keep the current workspace.
function target(to, current) {
  const [pathname, query] = to.split('?');
  const params = new URLSearchParams(current);
  for (const [key, value] of new URLSearchParams(query)) params.set(key, value);
  return { pathname, search: params.toString() };
}

// An action either opens another screen or sends one request, after confirmation when asked.
function Action({ action, run, busy, label }) {
  const { search } = useLocation();
  const [choice, setChoice] = useState(action.select?.options.length === 1 ? action.select.options[0].value : undefined);
  if (action.to) return <Link to={target(action.to, search)}>{action.label}</Link>;
  const send = () => run(action, action.select ? { ...action.body, [action.select.name]: choice } : action.body);
  return <span className="insight-action">
    {action.select && <Select aria-label={`${action.select.label}: ${label}`} placeholder={action.select.label} value={choice}
      options={action.select.options} onChange={setChoice} popupMatchSelectWidth={false} />}
    <Button loading={busy} disabled={action.select && !choice} aria-label={`${action.label}: ${label}`}
      onClick={() => action.confirm ? confirmAction({ action: action.label, consequence: action.confirm, keepLabel: 'Cancel', onConfirm: send }) : send()}>
      {action.label}
    </Button>
  </span>;
}

function TablePanel({ panel, run, busy, canAct }) {
  const [sort, setSort] = useState(null);
  const [query, setQuery] = useState('');
  const allowed = list => (list || []).filter(action => action.to || canAct(action.url));
  const columns = panel.columns.map(column => ({ ...column, render: row => <Cell value={row[column.key]} /> }));
  if (panel.rows.some(row => allowed(row.actions).length)) columns.push({ key: 'actions', label: 'Action', sortable: false,
    render: row => <span className="insight-actions">{allowed(row.actions).map(action => <Action key={action.label} action={action} run={run}
      busy={busy === action.url + JSON.stringify(action.body)} label={row[panel.columns[0].key]?.text ?? row[panel.columns[0].key]} />)}</span> });
  // Keyed by content and position, so a row never inherits the picked value of one that left the list.
  let rows = panel.rows.map((row, index) => ({ key: index + JSON.stringify(row), ...row }));
  if (query) rows = rows.filter(({ key, ...row }) => searchText(row).includes(query.trim().toLowerCase()));
  if (sort) rows = [...rows].sort((a, b) => {
    const [x, y] = [sortValue(a[sort.key]), sortValue(b[sort.key])];
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'en-IN', { numeric: true });
    return sort.direction === 'ascending' ? order : -order;
  });
  const toolbar = panel.action && canAct(panel.action.url);
  return <Panel title={panel.title} count={panel.rows.length || null} extra={toolbar &&
    <Action action={panel.action} run={run} busy={busy === panel.action.url + JSON.stringify(panel.action.body)} label={panel.title} />}>
    {panel.search !== false && panel.rows.length > 8 && <Input.Search className="insight-search" allowClear aria-label={`Search ${panel.title}`} placeholder="Search name, roll number or detail"
      value={query} onChange={event => setQuery(event.target.value)} />}
    <DataTable label={panel.title} columns={columns} rows={rows} empty={query ? 'Nothing matches that search.' : panel.empty} sort={sort}
      onSort={key => setSort(current => ({ key, direction: current?.key === key && current.direction === 'ascending' ? 'descending' : 'ascending' }))} />
  </Panel>;
}

function BarsPanel({ panel }) {
  const max = panel.max || Math.max(...panel.items.map(item => item.value), 1);
  return <Panel title={panel.title}>
    {!panel.items.length ? <EmptyState title={panel.empty} /> : <ul className="insight-bars">
      {panel.items.map(item => <li key={item.label}>
        <span>{item.label}</span><strong>{item.display}</strong>
        <span className="insight-track" aria-hidden="true"><span style={{ width: `${Math.max(0, item.value) / max * 100}%` }} /></span>
      </li>)}
    </ul>}
  </Panel>;
}

const attendanceLabel = { P: 'Present', A: 'Absent', OD: 'On duty' };
function CalendarPanel({ panel }) {
  const [year, month] = panel.month.split('-').map(Number);
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const offset = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const marked = new Map(panel.days.map(day => [Number(day.date.slice(8)), day.status]));
  return <Panel title={panel.title}>
    {!panel.days.length ? <EmptyState title={panel.empty} /> : <ol className="insight-calendar" aria-label={`Attendance for ${panel.title}`}>
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(name => <li key={name} className="insight-weekday" aria-hidden="true">{name}</li>)}
      {Array.from({ length: offset }, (_, index) => <li key={`blank-${index}`} aria-hidden="true" />)}
      {Array.from({ length: days }, (_, index) => {
        const status = marked.get(index + 1);
        return <li key={index} className={`insight-day ${status ? `is-${status.toLowerCase()}` : ''}`}
          aria-label={`${index + 1}: ${attendanceLabel[status] || 'Not marked'}`}>
          <span>{index + 1}</span><strong aria-hidden="true">{status || ''}</strong>
        </li>;
      })}
    </ol>}
    <p className="t-meta">P present, A absent, OD on duty</p>
  </Panel>;
}

const stepWord = { done: 'Done', current: 'Waiting here', upcoming: 'Not yet' };
function RequestsPanel({ panel }) {
  return <Panel title={panel.title} count={panel.items.length || null}>
    {!panel.items.length ? <EmptyState title={panel.empty} /> : <ul className="insight-requests">
      {panel.items.map(item => <li key={item.id}>
        <div className="insight-request-head"><h3 className="t-name">{item.title}</h3><StatusBadge tone={item.state.tone}>{item.state.text}</StatusBadge></div>
        <p className="t-meta">{item.detail}</p>
        <ol className="insight-steps">{item.steps.map((step, index) => <li key={index} className={`is-${step.state}`}>
          <span>{step.label}</span><small>{stepWord[step.state]}</small>
        </li>)}</ol>
      </li>)}
    </ul>}
  </Panel>;
}

const panels = { table: TablePanel, bars: BarsPanel, calendar: CalendarPanel, requests: RequestsPanel };

export default function InsightPage({ title, url, role }) {
  const { can } = usePermissions();
  const [studentId, setStudentId] = useState();
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(null);

  const load = useCallback(async signal => {
    setState(current => ({ ...current, loading: true, error: null }));
    try {
      const { data } = await api.get(url, { params: studentId ? { studentId } : undefined, signal });
      if (!signal?.aborted) setState({ data, updatedAt: Date.now(), loading: false });
    } catch (error) {
      if (!signal?.aborted) setState({ error: error.response?.data?.message || 'Unable to load this page. Check the connection and retry.', loading: false });
    }
  }, [url, studentId]);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const canAct = target => Boolean(apiPermission(target, 'POST', role)?.any.some(({ screen, action }) => can(screen, action)));
  const run = async (action, body) => {
    setBusy(action.url + JSON.stringify(action.body));
    try {
      const { data } = await api.post(action.url, body);
      message.success(data.message);
      await load();
    } catch (error) {
      if (error.code !== 'ERR_CANCELED') message.error(error.response?.data?.message || 'Unable to complete this action.');
    } finally {
      setBusy(null);
    }
  };

  const { data, error, loading, updatedAt } = state;
  return <div className="insight-page">
    <PageHeader title={title} updatedAt={updatedAt} onRefresh={() => load()} refreshing={loading}
      actions={data?.children?.options.length > 1 && <Select aria-label="Student" value={data.children.value} options={data.children.options}
        onChange={setStudentId} popupMatchSelectWidth={false} />} />
    {error && <Panel title={title} error={error} onRetry={() => load()} />}
    {!data && loading && <p role="status">Loading {title.toLowerCase()}…</p>}
    {!error && data && <>
      {data.metrics.length > 0 && <div className="insight-metrics">{data.metrics.map(item => <Metric key={item.title} {...item} />)}</div>}
      <div className="insight-panels">{data.panels.map(panel => {
        const View = panels[panel.kind];
        return <div key={panel.title} className={panel.wide ? 'insight-wide' : undefined}><View panel={panel} run={run} busy={busy} canAct={canAct} /></div>;
      })}</div>
    </>}
  </div>;
}
