import React,{useEffect,useState} from 'react';
import { App, Button, Input, Pagination, Space } from 'antd';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import InfoNotice from '../common/InfoNotice';
import Alert from '../common/WorkspaceAlert';
import { errorText, istDateTime } from './procurementFormat';
import ProcPanel from './ProcPanel';
import RegisterTable from '../common/table/RegisterTable';

export default function ProcurementPilotFeedback({role,overview}){
  const {user}=useAuth(),location=useLocation(),{message}=App.useApp();
  const key='procurement-pilot-note:'+String(user?.userId||user?.id||role);
  const [open,setOpen]=useState(false),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [logOpen,setLogOpen]=useState(false),[logs,setLogs]=useState(null),[page,setPage]=useState(1);
  const record=location.pathname.split('/').findLast(segment=>/^\d+$/.test(segment))||null;
  const pagePath=location.pathname;
  useEffect(()=>{
    if(!logOpen||role!=='admin')return;
    api.get('/procurement/pilot-feedback',{params:{page}}).then(response=>setLogs(response.data.data)).catch(error=>message.error(errorText(error)));
  },[logOpen,page,role]);
  async function send(){
    setBusy(true);setError('');
    try{const response=await api.post('/procurement/pilot-feedback',{page:pagePath,record_reference:record,message:text});message.success('Report saved #'+response.data.data.id);setText('');setOpen(false);}
    catch(error){setError(errorText(error));}finally{setBusy(false);}
  }
  return <div className="proc-pilot">
    {overview&&<InfoNotice storageKey={key} size="compact" className="mb-2" closeLabel="Dismiss pilot notice">Procurement pilot. Report any issues you encounter.</InfoNotice>}
    <Space><Button type="link" onClick={()=>{setError('');setOpen(true);}}>Report a problem</Button>{role==='admin'&&<Button type="link" onClick={()=>setLogOpen(true)}>Pilot reports</Button>}</Space>
    <ProcPanel title="Report a problem" subtitle={pagePath+(record?', record '+record:'')} width={480} open={open} onClose={()=>setOpen(false)} onOk={send} okText="Submit report" confirmLoading={busy} okButtonProps={{disabled:!text.trim()}}>
      <div className="proc-form">
      {error&&<Alert persistent type="error" title={error}/>}
      <Input.TextArea aria-label="Describe the issue" placeholder="Describe the issue" value={text} maxLength={1000} rows={4} onChange={event=>setText(event.target.value)}/>
      </div>
    </ProcPanel>
    <ProcPanel title="Pilot reports" open={logOpen} onClose={()=>setLogOpen(false)} footer={null} width={850}>
      <div className="proc-form"><RegisterTable rowKey="id" dataSource={logs?.rows||[]} pagination={false} scroll={{x:650}} columns={[{title:'ID',dataIndex:'id'},{title:'Role',dataIndex:'role'},{title:'Page',dataIndex:'page'},{title:'Message',dataIndex:'message'},{title:'Date',render:(_,row)=>istDateTime(row.createdAt)}]}/>
      <Pagination current={page} pageSize={25} total={logs?.total||0} showSizeChanger={false} onChange={setPage}/></div>
    </ProcPanel>
  </div>;
}
