import React, { useEffect, useState } from 'react';
import { Button, Card, Input, Pagination, Select, Space, Tabs } from 'antd';
import Alert from '../common/WorkspaceAlert';
import api from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import ReportPreview from '../common/ReportPreview';
import { saveBlob } from '../../utils/reportExport';
import { currency, errorText } from './procurementFormat';

const kinds=[['requirements','Requirements'],['quotes','Quotations'],['purchases','Purchases'],['stock','Stock'],['suppliers','Suppliers'],['finance','Finance']];
const label=key=>key.replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
const isMoney=key=>['committed','invoiced','paid','credits','refunds','advances','outstanding','tax','stock_value','estimated_value','awarded_value','goods_value'].includes(key);

function Chart({title,rows=[]}) {
  const max=Math.max(1,...rows.map(row=>Number(row.value)));
  return <Card size="small" title={title}>
    {rows.map(row=><div key={row.name} className="mb-3">
      <div className="flex justify-between gap-2"><span>{row.name}</span><strong>{currency(row.value)}</strong></div>
      <div className="h-2 rounded bg-slate-100 mt-1"><div className="h-full rounded bg-blue-600" style={{width:Math.max(0,Number(row.value)/max*100)+'%'}}/></div>
    </div>)}
    {!rows.length&&<p>No expenditure recorded.</p>}
  </Card>;
}
export default function ProcurementReports({inventories=[]}) {
  const {can}=usePermissions();
  const [kind,setKind]=useState('requirements'),[inventory,setInventory]=useState(undefined),[from,setFrom]=useState(''),[to,setTo]=useState(''),[search,setSearch]=useState('');
  const [sort,setSort]=useState(undefined),[direction,setDirection]=useState('asc'),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(25);
  const [report,setReport]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[downloading,setDownloading]=useState(false);
  const available=kinds.filter(([id])=>!['finance','suppliers'].includes(id)||can('procurement-finance'));
  const dated=!['stock','suppliers'].includes(kind);
  const params={inventory_id:inventory,from:dated?from:undefined,to:dated?to:undefined,search,sort,direction,page,page_size:pageSize};
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError('');
    api.get('/procurement/reports/'+kind,{params,signal:controller.signal}).then(response=>{if(!controller.signal.aborted)setReport(response.data.data);})
      .catch(failure=>{if(!controller.signal.aborted){setReport(null);setError(errorText(failure));}})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[kind,inventory,from,to,search,sort,direction,page,pageSize]);
  async function download(format) {
    setDownloading(true);
    try{const response=await api.get('/procurement/reports/'+kind+'/download',{params:{...params,format},responseType:'blob'});saveBlob(response.data,'procurement-'+kind+'.'+format);}
    catch(failure){setError(errorText(failure));}finally{setDownloading(false);}
  }
  return <div className="space-y-4">
    <Tabs activeKey={kind} onChange={id=>{setKind(id);setPage(1);setSort(undefined);setReport(null);}} items={available.map(([key,text])=>({key,label:text}))}/>
    <Card size="small"><Space wrap>
      <Select aria-label="Inventory" placeholder="All assigned inventories" allowClear value={inventory} onChange={value=>{setInventory(value);setPage(1);}} style={{minWidth:180}} options={inventories.map(row=>({value:row.id,label:row.name}))}/>
      {dated&&<><label>From <Input type="date" value={from} onChange={event=>{setFrom(event.target.value);setPage(1);}}/></label><label>Through <Input type="date" value={to} onChange={event=>{setTo(event.target.value);setPage(1);}}/></label></>}
      <Input.Search aria-label="Search report" placeholder="Search report" onSearch={value=>{setSearch(value);setPage(1);}} allowClear/>
      <Select aria-label="Sort column" placeholder="Sort by" allowClear value={sort} onChange={value=>{setSort(value);setPage(1);}} style={{minWidth:130}} options={Object.keys(report?.rows?.[0]||{}).map(value=>({value,label:label(value)}))}/>
      <Select aria-label="Sort direction" value={direction} onChange={value=>{setDirection(value);setPage(1);}} options={[{value:'asc',label:'Ascending'},{value:'desc',label:'Descending'}]}/>
    </Space></Card>
    {error&&<Alert type="error" message={error}/>}
    {report?.summary?.length>0&&<div className="grid grid-cols-2 md:grid-cols-4 gap-3">{report.summary.map(([key,value])=><Card size="small" key={key}><small>{label(key)}</small><div className="text-lg font-semibold">{isMoney(key)?currency(value):value}</div></Card>)}</div>}
    {kind==='finance'&&report?.charts&&<div className="grid grid-cols-1 lg:grid-cols-2 gap-3"><Chart title="Supplier expenditure" rows={report.charts.suppliers}/><Chart title="Category expenditure" rows={report.charts.categories}/></div>}
    <Card loading={loading} title={available.find(([key])=>key===kind)?.[1]} extra={can('procurement-reports','export')&&<Space wrap>{['xlsx','csv','pdf'].map(format=><Button key={format} disabled={!report?.total} loading={downloading} onClick={()=>download(format)}>{format.toUpperCase()}</Button>)}</Space>}>
      {report&&<><ReportPreview serverPage rows={report.rows} title={kind} label={label} formatValue={(value,key)=>value==null?'—':isMoney(key)?currency(value):String(value)}/>
        <Pagination className="mt-3" current={page} pageSize={pageSize} total={report.total} showSizeChanger onChange={(next,size)=>{setPage(size===pageSize?next:1);setPageSize(size);}} showTotal={total=>total+' records'}/></>}
    </Card>
  </div>;
}
