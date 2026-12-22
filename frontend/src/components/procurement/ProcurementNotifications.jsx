import React, { useEffect, useState } from 'react';
import { App, Button, Checkbox, InputNumber, Pagination, Select, Skeleton, Switch } from 'antd';
import Alert from '../common/WorkspaceAlert';
import api from '../../services/api';
import DataTable from '../ui/DataTable';
import Panel from '../ui/Panel';
import StatusBadge from '../ui/StatusBadge';
import ActionFooter from './ActionFooter';
import { LedgerSummary } from './ProcurementPage';
import { errorText, istDateTime } from './procurementFormat';

const channels=['inApp','email','sms'];
const names={inApp:'In-app',email:'Email',sms:'SMS'};
const deliveryStates={pending:['Pending','neutral'],sending:['Sending','info'],sent:['Sent','success'],failed:['Failed','danger'],skipped:['Skipped','neutral']};
// "Supplier Profile Updated" reads as "Supplier profile updated". Short capitals such as SMS stay.
const sentence=(text='')=>String(text).replace(/(\S)(\S*)/g,(word,first,rest,index)=>index&&rest&&rest!==rest.toUpperCase()?first.toLowerCase()+rest:word).replace('Out-of-Stock','Out of stock');
export function ProcurementPreferences(){
  const {message}=App.useApp(),[data,setData]=useState(null),[preferences,setPreferences]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[dirty,setDirty]=useState(false);
  useEffect(()=>{api.get('/procurement/settings/notifications').then(response=>{setData(response.data.data);setPreferences(response.data.data.preferences);}).catch(failure=>setError(errorText(failure)));},[]);
  const toggle=(event,channel,value)=>change(old=>({...old,events:{...old.events,[event.eventType]:{...event.defaultChannels,...old.events[event.eventType],[channel]:value}}}));
  async function save(){setBusy(true);try{await api.put('/procurement/settings/notifications',preferences);setDirty(false);setError('');message.success('Preferences saved');}catch(failure){setError(errorText(failure));}finally{setBusy(false);}}
  const change=next=>{setDirty(true);setPreferences(next);};
  if(!preferences)return error?<Alert persistent type="error" title={error}/>:<Panel title="Notification channels"><Skeleton active title={false}/></Panel>;
  const modules=[...new Set(data.events.map(event=>event.module))];
  return <>{error&&<Alert persistent type="error" title={error}/>}
    <Panel title="Notification channels"><div className="proc-panel-body"><p className="proc-muted">Turn a channel off here to silence it for every event below.</p>
      <div className="proc-channels">{channels.map(channel=><Checkbox key={channel} checked={preferences.global[channel]} onChange={event=>change(old=>({...old,global:{...old.global,[channel]:event.target.checked}}))}>{names[channel]}</Checkbox>)}</div></div></Panel>
    <div className="proc-preferences">{modules.map(module=><Panel key={module} title={sentence(module[0].toUpperCase()+module.slice(1))}>
      <div className="proc-channel-table"><DataTable label={module+' events'} rows={data.events.filter(event=>event.module===module).map(event=>({...event,key:event.eventType}))} columns={[{key:'label',label:'Event',render:event=>sentence(event.label)},
        ...channels.map(channel=>({key:channel,label:names[channel],render:event=><Checkbox aria-label={event.label+' '+names[channel]} checked={preferences.events[event.eventType]?.[channel]??event.defaultChannels[channel]} disabled={!preferences.global[channel]} onChange={box=>toggle(event,channel,box.target.checked)}/>}))]}/></div>
    </Panel>)}</div>
    <ActionFooter summary={dirty?'You have unsaved changes':'Preferences are up to date'}><Button type="primary" loading={busy} disabled={!dirty} onClick={save}>Save preferences</Button></ActionFooter>
  </>;
}
export function ProcurementReminders(){
  const {message}=App.useApp(),[setting,setSetting]=useState(null),[logs,setLogs]=useState(null),[status,setStatus]=useState(undefined),[page,setPage]=useState(1),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const load=()=>api.get('/procurement/settings/reminders').then(response=>setSetting(response.data.data)).catch(failure=>setError(errorText(failure)));
  const loadLogs=()=>api.get('/procurement/delivery-logs',{params:{page,status}}).then(response=>setLogs(response.data.data)).catch(failure=>setError(errorText(failure)));
  useEffect(()=>{load();},[]);
  useEffect(()=>{loadLogs();},[page,status]);
  async function action(path,method,body){setBusy(true);setError('');try{await api[method](path,body);message.success('Saved');await Promise.all([load(),loadLogs()]);}catch(failure){setError(errorText(failure));}finally{setBusy(false);}}
  const update=(key,value)=>setSetting(old=>({...old,[key]:value}));
  const delivery=state=>{const [text,tone]=deliveryStates[state]||[state,'neutral'];return <StatusBadge dot tone={tone}>{text}</StatusBadge>;};
  const anyFailed=(logs?.rows||[]).some(row=>row.status==='failed');
  const anyDetail=(logs?.rows||[]).some(row=>row.last_error);
  return <>{error&&<Alert persistent type="error" title={error}/>}
    {setting&&<LedgerSummary label="Reminder status" items={[{label:'Reminders',value:setting.enabled?'On':'Off',lead:true},{label:'Sent before a deadline',value:setting.lead_hours+(setting.lead_hours===1?' hour':' hours')},{label:'Last run',value:setting.last_run_at?istDateTime(setting.last_run_at)+' IST':'Not run yet'}]}/>}
    <Panel title="Reminder schedule">{!setting?!error&&<Skeleton active title={false}/>:<div className="proc-form proc-form-narrow">
      <div className="proc-switch"><Switch id="reminders-enabled" checked={setting.enabled} onChange={value=>update('enabled',value)}/><label htmlFor="reminders-enabled">Send reminders automatically</label></div>
      <label>Lead time (hours)<InputNumber min={1} max={168} precision={0} value={setting.lead_hours} onChange={value=>update('lead_hours',value)}/><small>How long before a deadline the reminder goes out.</small></label>
      <div className="proc-channels"><Checkbox checked={setting.email_enabled} onChange={event=>update('email_enabled',event.target.checked)}>Also send email</Checkbox><Checkbox checked={setting.sms_enabled} onChange={event=>update('sms_enabled',event.target.checked)}>Also send SMS</Checkbox></div>
      <div className="proc-actions"><Button type="primary" loading={busy} disabled={!setting.lead_hours} onClick={()=>action('/procurement/settings/reminders','put',setting)}>Save settings</Button><Button disabled={busy} onClick={()=>action('/procurement/reminders/trigger','post',{})}>Run now</Button><Button disabled={busy} onClick={()=>action('/procurement/reminders/test','post',{})}>Send test</Button></div>
    </div>}</Panel>
    <Panel title="Delivery log" count={logs?.total} extra={<Button onClick={loadLogs}>Refresh</Button>}>
      <div className="proc-toolbar"><label>Status<Select aria-label="Delivery status" placeholder="All statuses" allowClear value={status} onChange={value=>{setStatus(value);setPage(1);}} options={Object.entries(deliveryStates).map(([value,[label]])=>({value,label}))}/></label></div>
      {logs?<DataTable label="Delivery log" rows={logs.rows} empty={status?'No deliveries with this status':'Nothing sent yet'} emptyReason={status?'Clear the status to see every delivery.':'Each notification appears here once it is queued.'} columns={[
        {key:'event',label:'Event',render:row=><strong>{sentence(row.event?.title||'Unknown event')}</strong>},{key:'recipient',label:'Sent to',render:row=>'User '+row.user_id},{key:'channel',label:'Channel',render:row=>names[row.channel]||row.channel},
        {key:'status',label:'Status',render:row=>delivery(row.status)},{key:'attempts',label:'Attempts',numeric:true},...(anyDetail?[{key:'detail',label:'Problem',render:row=>row.last_error||'—'}]:[]),
        ...(anyFailed?[{key:'action',label:'Retry',render:row=>row.status==='failed'&&<Button disabled={busy} onClick={()=>action('/procurement/delivery-logs/'+row.id+'/retry','post',{})}>Retry</Button>}]:[])]}/>:!error&&<Skeleton active title={false}/>}
      {logs?.total>50&&<Pagination className="proc-pagination" current={page} pageSize={50} total={logs.total} showSizeChanger={false} onChange={setPage}/>}
    </Panel>
  </>;
}
