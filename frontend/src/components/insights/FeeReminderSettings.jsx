import { useCallback, useEffect, useState } from 'react';
import { Button, InputNumber, Switch } from 'antd';
import api from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import { message } from '../common/workspaceFeedback';
import PageHeader from '../ui/PageHeader';
import Panel from '../ui/Panel';
import './insights.css';

const numbers = [
  ['days_before', 'Start reminding this many days before the due date', 0, 30],
  ['repeat_days', 'Days between reminders to the same resident', 1, 60],
  ['grace_days', 'Days to pay a student charge that has no due date', 0, 90],
];

export default function FeeReminderSettings() {
  const { can } = usePermissions();
  const [values, setValues] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const editable = can('fee-reminder-settings', 'edit');

  const load = useCallback(() => {
    setError(null);
    api.get('/insights/fee-reminders').then(({ data }) => setValues(data.settings))
      .catch(reason => setError(reason.response?.data?.message || 'Unable to load reminder settings.'));
  }, []);
  useEffect(load, [load]);

  const set = (key, value) => setValues(current => ({ ...current, [key]: value }));
  const save = async event => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put('/insights/fee-reminders', values);
      setValues(data.settings);
      message.success(data.message);
    } catch (reason) {
      message.error(reason.response?.data?.message || 'Unable to save reminder settings.');
    } finally {
      setSaving(false);
    }
  };

  return <div className="insight-page">
    <PageHeader title="Fee reminder settings" info="Automatic reminders for unpaid fees, across every hostel. Wardens can still send a reminder by hand." />
    {error && <Panel title="Automatic reminders" error={error} onRetry={load} />}
    {!error && !values && <p role="status">Loading reminder settings…</p>}
    {values && <Panel title="Automatic reminders">
      <form className="insight-form" onSubmit={save}>
        <label><Switch checked={values.enabled} disabled={!editable} onChange={value => set('enabled', value)} />
          <span>Send reminders automatically</span></label>
        <label><Switch checked={values.notify_parents} disabled={!editable} onChange={value => set('notify_parents', value)} />
          <span>Send a copy to linked parents</span></label>
        {numbers.map(([key, label, min, max]) => <label key={key} className="insight-number">
          <span>{label}</span>
          <InputNumber min={min} max={max} precision={0} value={values[key]} disabled={!editable} onChange={value => set(key, value)} />
        </label>)}
        <p className="t-meta">Reminders go out between 9 am and 7 pm, at most once a day for each resident.</p>
        {editable && <Button type="primary" htmlType="submit" loading={saving}
          disabled={numbers.some(([key]) => values[key] === null)}>Save settings</Button>}
      </form>
    </Panel>}
  </div>;
}
