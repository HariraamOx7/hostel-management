import React, { useEffect, useState } from 'react';
import { App, Button, Card, Checkbox, InputNumber, Pagination, Select, Space, Switch, Table } from 'antd';
import Alert from '../common/WorkspaceAlert';
import api from '../../services/api';
import { errorText } from './procurementFormat';

const channels=['inApp','email','sms'];
const names={inApp:'In-app',email:'Email',sms:'SMS'};
export function ProcurementPreferences(){
  const {message}=App.useApp(),[data,setData]=useState(null),[preferences,setPreferences]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{api.get('/procurement/settings/notifications').then(response=>{setData(response.data.data);setPreferences(response.data.data.preferences);}).catch(failure=>setError(errorText(failure)));},[]);
  const toggle=(event,channel,value)=>setPreferences(old=>({...old,events:{...old.events,[event.eventType]:{...event.defaultChannels,...old.events[event.eventType],[channel]:value}}}));
  async function save(){setBusy(true);try{await api.put('/procurement/settings/notifications',preferences);message.success('Preferences saved');}catch(failure){setError(errorText(failure));}finally{setBusy(false);}}
  return <div className="space-y-4">{error&&<Alert type="error" message={error}/>}
    <Card title="Notification channels" loading={!preferences}>{preferences&&<Space wrap>{channels.map(channel=><Checkbox key={channel} checked={preferences.global[channel]} onChange={event=>setPreferences(old=>({...old,global:{...old.global,[channel]:event.target.checked}}))}>{names[channel]}</Checkbox>)}</Space>}</Card>
    {data&&preferences&&[...new Set(data.events.map(event=>event.module))].map(module=><Card key={module} title={module[0].toUpperCase()+module.slice(1)} size="small">
      <Table rowKey="eventType" size="small" pagination={false} dataSource={data.events.filter(event=>event.module===module)} columns={[{title:'Event',dataIndex:'label'},...channels.map(channel=>({title:names[channel],align:'center',render:(_,event)=><Checkbox aria-label={event.label+' '+names[channel]} checked={preferences.events[event.eventType]?.[channel]??event.defaultChannels[channel]} disabled={!preferences.global[channel]} onChange={change=>toggle(event,channel,change.target.checked)}/>}))]}/>
    </Card>)}
    {preferences&&<Button type="primary" loading={busy} onClick={save}>Save preferences</Button>}
  </div>;
}
export function ProcurementReminders(){
  const {message}=App.useApp(),[setting,setSetting]=useState(null),[logs,setLogs]=useState(null),[status,setStatus]=useState(undefined),[page,setPage]=useState(1),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const load=()=>api.get('/procurement/settings/reminders').then(response=>setSetting(response.data.data)).catch(failure=>setError(errorText(failure)));
  const loadLogs=()=>api.get('/procurement/delivery-logs',{params:{page,status}}).then(response=>setLogs(response.data.data)).catch(failure=>setError(errorText(failure)));
  useEffect(()=>{load();},[]);
  useEffect(()=>{loadLogs();},[page,status]);
  async function action(path,method,body){setBusy(true);setError('');try{await api[method](path,body);message.success('Saved');await Promise.all([load(),loadLogs()]);}catch(failure){setError(errorText(failure));}finally{setBusy(false);}}
  const update=(key,value)=>setSetting(old=>({...old,[key]:value}));
  return <div className="space-y-4">{error&&<Alert type="error" message={error}/>}
    <Card title="Reminder schedule" loading={!setting}>{setting&&<div className="space-y-3">
      <label className="flex gap-3 items-center"><Switch checked={setting.enabled} onChange={value=>update('enabled',value)}/>Enable scheduled reminders</label>
      <label>Lead time (hours) <InputNumber min={1} max={168} precision={0} value={setting.lead_hours} onChange={value=>update('lead_hours',value)}/></label>
      <div><Space wrap><Checkbox checked={setting.email_enabled} onChange={event=>update('email_enabled',event.target.checked)}>Enable email</Checkbox><Checkbox checked={setting.sms_enabled} onChange={event=>update('sms_enabled',event.target.checked)}>Enable SMS</Checkbox></Space></div>
      <p>Last run {setting.last_run_at?new Date(setting.last_run_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Pending'}</p>
      <Space wrap><Button type="primary" loading={busy} onClick={()=>action('/procurement/settings/reminders','put',setting)}>Save settings</Button><Button disabled={busy} onClick={()=>action('/procurement/reminders/trigger','post',{})}>Run now</Button><Button disabled={busy} onClick={()=>action('/procurement/reminders/test','post',{})}>Send test</Button></Space>
    </div>}</Card>
    <Card title="Delivery log" extra={<Space><Select placeholder="All statuses" allowClear value={status} onChange={value=>{setStatus(value);setPage(1);}} style={{minWidth:130}} options={['pending','sending','sent','failed','skipped'].map(value=>({value,label:value}))}/><Button onClick={loadLogs}>Refresh</Button></Space>}>
      <Table rowKey="id" scroll={{x:720}} dataSource={logs?.rows||[]} pagination={false} columns={[{title:'Event',render:(_,row)=>row.event?.title},{title:'Recipient ID',dataIndex:'user_id'},{title:'Channel',dataIndex:'channel'},{title:'Status',dataIndex:'status'},{title:'Attempts',dataIndex:'attempts'},{title:'Detail',dataIndex:'last_error'},{title:'Action',render:(_,row)=>row.status==='failed'&&<Button disabled={busy} onClick={()=>action('/procurement/delivery-logs/'+row.id+'/retry','post',{})}>Retry</Button>}]}/>
      <Pagination className="mt-3" current={page} pageSize={50} total={logs?.total||0} showSizeChanger={false} onChange={setPage}/>
    </Card>
  </div>;
}
