import React, { useState } from 'react';
import { App, Badge, Button, Checkbox, Empty, Input, InputNumber, Select, Switch } from 'antd';
import { ArrowRight, Bell, Building2, ClipboardList, Columns3, FileText, LayoutDashboard, PackageCheck, Plus, Printer, ReceiptText, Settings, Store, Users, Warehouse, ChartColumn, LogIn, ChevronRight } from 'lucide-react';
import WorkspaceContextHeader from './components/common/WorkspaceContextHeader';
import SidePanel from './components/common/SidePanel';
import StatusBadge from './components/ui/StatusBadge';
import { InvoicesAndPayments, OrderPanel, orderStage, PurchaseOrders, StageBadge } from './ProcurementOrders';
import { allocate, billed, consolidate, dateLabel, due, money, orderTotal, paid, periodOpen, remaining, round, sampleData, status, sum, today, total } from './procurementData';
import './procurementFlow.css';

const navigation = {
  Admin: ['Overview','Requirements','Compare quotations','Purchase orders','Invoices & payments','Reports','Stock','Catalogue','Stores','Suppliers','Users','Settings'],
  Store: ['Overview','New request','Request history','Purchase orders','Stock','Invoices & payments'],
  Supplier: ['Overview','Quotations','Purchase orders','Invoices & payments','Profile']
};
const icons = { Overview: LayoutDashboard, Requirements: ClipboardList, 'Compare quotations': Columns3,
  'Purchase orders': PackageCheck, 'Invoices & payments': ReceiptText, Reports: ChartColumn,
  Stock: Warehouse, Catalogue: FileText, Stores: Building2, Suppliers: Store, Users, Settings,
  'New request': Plus, 'Request history': ClipboardList, Quotations: FileText, Profile: Store };
const options = entries => entries.map(entry => typeof entry === 'string'
  ? { value: entry, label: entry } : { value: entry.id, label: entry.name });
const replace = (rows, row) => rows.map(old => old.id === row.id ? row : old);

function Tag({ children }) {
  const tone = ['Paid','Received','Approved','Active','In stock','Submitted'].includes(children) ? 'success'
    : ['Pending','Partial','Low stock','Payment due','To dispatch'].includes(children) ? 'warning' : 'info';
  return <StatusBadge dot tone={tone}>{children}</StatusBadge>;
}
function Row({ title, note, children }) {
  return <div className="proc-row"><div><b>{title}</b>{note && <small>{note}</small>}</div>{children}</div>;
}
function Print() {
  return <Button icon={<Printer size={16}/>} onClick={() => window.print()}>Print / Save PDF</Button>;
}
function Fields({ value, change, fields, disabled=false }) {
  return <div className="flow-fields">{fields.map(([key, label, type, required]) =>
    <label key={key}>{label}{required && ' *'}
      {type === 'number' ? <InputNumber disabled={disabled} min={0} precision={2} value={value[key]} onChange={next => change({ [key]: next })}/>
        : Array.isArray(type) ? <Select options={options(type)} value={value[key]} onChange={next => change({ [key]: next })}/>
        : <Input type={type || 'text'} value={value[key] ?? ''} onChange={event => change({ [key]: event.target.value })}/>}
    </label>)}</div>;
}
const basic = [['name','Business name','text',true],['contact','Contact person','text',true],['email','Email','email',true],['phone','Mobile number']];
const profile = [
  ['Business information', basic],
  ['Address', [['address','Street and area'],['city','City'],['state','State'],['pin','Pincode'],['country','Country']]],
  ['Tax and registration', [['gst','GST number'],['pan','PAN'],['registration','Registration number'],['license','Trade / FSSAI licence'],['website','Website']]],
  ['Banking', [['bank','Bank name'],['holder','Account holder'],['account','Account number'],['ifsc','IFSC'],['upi','UPI ID']]],
  ['Delivery and terms', [['area','Delivery area'],['time','Delivery time'],['minimum','Minimum order ₹','number'],['terms','Payment terms']]]
];
const directoryFields = {
  stores: [['name','Inventory name','text',true],['campus','Campus'],['contact','In-charge','text',true],['email','Email'],['phone','Mobile number']],
  vendors: [...basic,['gst','GST number'],['address','Address'],['city','City']],
  items: [['name','Item name','text',true],['category','Category','text',true],['unit','Unit','text',true],['brand','Brand'],['spec','Specification'],['rate','Estimated unit rate ₹','number',true],['minimum','Minimum stock','number',true]]
};
const complete = (fields, row) => fields.every(([key,,,required]) => !required || String(row[key] ?? '').trim());
function Directory({ data, kind, save, registration, self }) {
  const [record, setRecord] = useState(self || (registration ? {} : null));
  const [search, setSearch] = useState('');
  const [verification,setVerification] = useState(null);
  const [code,setCode] = useState('');
  function simulateCode() {
    setCode('');
    setVerification(String(Math.floor(100000 + Math.random()*900000)));
  }
  const fields = directoryFields[kind];
  const edit = patch => setRecord({ ...record, ...patch });
  const valid = record && complete(fields, record) && (!record.email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(record.email));
  const submit = () => {
    save({ active:true, ...record, name:record.name.trim() });
    if (!self && !registration) setRecord(null);
  };
  if (self || registration) return <>
    <section className="proc-card"><Row title={registration ? 'Register supplier' : record.name} note="Use fictional details in this preview">
      <Button type="primary" disabled={!valid || (registration && !record.phone?.trim())} onClick={registration?simulateCode:submit}>
        {registration ? 'Verify sample phone' : 'Save profile'}
      </Button>
      {registration && <SidePanel open={!!verification} title="Sample phone verification" onClose={()=>setVerification(null)}
        onOk={submit} okText="Create sample account" okButtonProps={{disabled:code!==verification}}>
        <div className="proc-detail"><p>{record.phone} · Simulated code {verification}</p>
          <Input aria-label="Sample code" value={code} maxLength={6} onChange={event=>setCode(event.target.value)}/>
          <Button type="link" onClick={simulateCode}>Generate another sample code</Button>
        </div>
      </SidePanel>}
    </Row></section>
    {profile.map(([title, group]) => <section className="proc-card flow-pad" key={title}>
      <h2>{title}</h2><Fields fields={registration ? group.map(field=>field[0]==='phone'?['phone','Sample mobile number','tel',true]:field) : group} value={record} change={edit}/>
    </section>)}
  </>;
  const label = { stores:'store', vendors:'supplier', items:'item' }[kind];
  const rows = data[kind].filter(row => [row.id,row.name,row.contact,row.gst,row.category,row.brand].join(' ').toLowerCase().includes(search.toLowerCase()));
  return <section className="proc-card">
    <div className="proc-tools"><Input allowClear placeholder={'Search ' + label + 's'} value={search} onChange={event => setSearch(event.target.value)}/>
      <Button type="primary" icon={<Plus size={16}/>} onClick={() => setRecord({active:true})}>Add {label}</Button></div>
    {rows.map(row => <Row key={row.id} title={row.name} note={[row.id,row.category,row.unit,row.contact,row.campus,row.email].filter(Boolean).join(' · ')}>
      <Tag>{row.active ? 'Active' : 'Inactive'}</Tag><Button onClick={() => setRecord(row)}>Edit</Button></Row>)}
    {!rows.length && <Empty/>}
    <SidePanel title={(record?.id ? 'Edit ' : 'Add ') + label} open={!!record} onClose={() => setRecord(null)} onOk={submit} okButtonProps={{disabled:!valid}}>
      {record && <><Fields fields={fields} value={record} change={edit}/>
        <Row title="Active"><Switch checked={record.active} onChange={active => edit({active})}/></Row></>}
    </SidePanel>
  </section>;
}

function Period({ data, update, remind }) {
  const [draft, setDraft] = useState(data.period);
  const change = patch => setDraft({...draft,...patch});
  const active = data.items.filter(item => item.active);
  return <>
    <section className="proc-card flow-pad"><h2>Requirement window</h2>
      <Fields value={draft} change={change} fields={[[ 'name','Campaign'],['month','Procurement month','month'],['start','Opens','date'],['end','Closes','date'],['notes','Store instructions']]}/>
      <Row title="Accept requests" note={'Preview date · ' + dateLabel(today)}><Switch checked={draft.enabled} onChange={enabled => change({enabled})}/></Row>
      <Row title="Authorised catalogue"><Button onClick={() => change({allowed:active.map(item=>item.id)})}>Select all</Button></Row>
      <Checkbox.Group options={options(active)} value={draft.allowed} onChange={allowed => change({allowed})}/>
      <div className="flow-actions"><Button type="primary" disabled={!draft.name.trim() || !draft.month || !draft.start || draft.end < draft.start || !active.some(item=>draft.allowed.includes(item.id))}
        onClick={() => update({period:draft},'Requirement window saved')}>Save window</Button></div>
    </section>
    <section className="proc-card"><Row title="Deadline reminders" note="Simulated delivery to active store accounts">
      <Button onClick={() => remind(true)}>Test reminder</Button><Button onClick={() => remind(false)}>Send reminders</Button>
    </Row></section>
  </>;
}

function NewRequest({ data, store, submit }) {
  const { period } = data;
  const [qty,setQty] = useState({});
  const [notes,setNotes] = useState('');
  const [search,setSearch] = useState('');
  const items = data.items.filter(item => item.active && period.allowed.includes(item.id));
  const lines = items.filter(item => qty[item.id] > 0).map(item => ({...item, qty:qty[item.id], received:0}));
  if (!periodOpen(period) || !items.length) return <Empty description="The request window is closed or has no authorised items."/>;
  return <>
    <section className="proc-card">
      <Row title={period.name + ' · ' + period.month} note={period.notes}><Tag>Closes {dateLabel(period.end)}</Tag></Row>
      <div className="proc-tools"><Input placeholder="Search catalogue" allowClear onChange={event=>setSearch(event.target.value)}/>
        <Button onClick={()=>setQty(Object.fromEntries(items.map(item=>[item.id,qty[item.id] || 1])))}>Add all</Button></div>
      {items.filter(item => [item.id,item.name,item.brand].join(' ').toLowerCase().includes(search.toLowerCase())).map(item =>
        <Row key={item.id} title={item.name} note={item.category + ' · ' + money(item.rate) + ' / ' + item.unit}>
          <InputNumber aria-label={item.name} placeholder="Qty" suffix={item.unit} min={0} precision={2} value={qty[item.id]} onChange={value=>setQty({...qty,[item.id]:value})}/>
        </Row>)}
      <div className="flow-pad"><Input.TextArea placeholder="Justification or delivery instructions" value={notes} onChange={event=>setNotes(event.target.value)}/></div>
    </section>
    <div className="proc-row proc-summary"><div><small>{lines.length} items · Estimated budget</small><strong>{money(total(lines))}</strong></div>
      <Button type="primary" disabled={!lines.length} onClick={()=>submit({store,lines,notes:notes || period.name,month:period.month,date:today,state:'Pending'})}>Submit request</Button></div>
  </>;
}

function Requests({ rows, admin, names, decide, invite, Register }) {
  const [selected,setSelected] = useState(null);
  const [comment,setComment] = useState('');
  const [batch,setBatch] = useState([]);
  const [review,setReview] = useState(false);
  const chosen = rows.filter(row => batch.includes(row.id) && row.state === 'Approved');
  const records = rows.map(row => ({...row,status:row.state,search:[row.id,row.month,row.date,names[row.store],row.notes,row.state,...row.lines.map(line=>line.name)].join(' ')}));
  return <>
    {admin && <section className="proc-card"><Row title="Consolidate approved requests" note="Select requests from the same procurement month.">
      <Button type="primary" disabled={!chosen.length} onClick={()=>setReview(true)}>Review indent ({chosen.length})</Button>
    </Row></section>}
    <Register rows={records} filters={['Pending','Approved','Invited','Ordered']} placeholder="Request, item or store">
      {visible => visible.map(row=><Row key={row.id} title={row.id + ' · ' + names[row.store]} note={[row.month,row.lines.length + ' items',money(total(row.lines)),row.notes].join(' · ')}>
        {admin && row.state === 'Approved' && <Checkbox checked={batch.includes(row.id)} disabled={chosen.length > 0 && row.month !== chosen[0].month}
          onChange={event=>setBatch(event.target.checked ? [...batch,row.id] : batch.filter(id=>id!==row.id))}>Include</Checkbox>}
        <Tag>{row.state}</Tag><Button onClick={()=>{setSelected(row); setComment('');}}>Review</Button>
      </Row>)}
    </Register>
    <SidePanel title={selected?.id} open={!!selected} onClose={()=>setSelected(null)} footer={null}>
      {selected && <div className="proc-detail">
        <h3>{names[selected.store]} · {selected.date}</h3><p>{selected.notes}</p>
        {selected.lines.map(line=><Row key={line.id} title={line.name} note={line.qty + ' ' + line.unit}>{money(line.qty * line.rate)}</Row>)}
        <Row title="Estimated budget">{money(total(selected.lines))}</Row>
        {selected.comment && <p>{selected.comment}</p>}
        {admin && selected.state === 'Pending' && <>
          <Input.TextArea placeholder="Decision remarks" value={comment} onChange={event=>setComment(event.target.value)}/>
          <div className="flow-actions">{['Reject','Approve'].map(action=><Button key={action} danger={action==='Reject'} type={action==='Approve'?'primary':'default'}
            disabled={action==='Reject' && !comment.trim()} onClick={()=>{decide(selected.id,action==='Approve'?'Approved':'Rejected',comment); setSelected(null);}}>{action}</Button>)}</div>
        </>}
        {!admin && selected.state==='Pending' && <Button danger onClick={()=>{decide(selected.id,'Withdrawn',''); setSelected(null);}}>Withdraw request</Button>}
      </div>}
    </SidePanel>
    <SidePanel title="Consolidated indent" open={review} onClose={()=>setReview(false)} okText="Invite suppliers" onOk={()=>{invite(chosen);setReview(false);setBatch([]);}}>
      <div className="proc-detail"><Print/>
        {consolidate(chosen).map(line=><Row key={line.id} title={line.name} note={line.allocations.map(entry=>names[entry.store]+' · '+entry.qty+' '+line.unit).join(' / ')}>
          <b>{line.qty} {line.unit}</b></Row>)}
      </div>
    </SidePanel>
  </>;
}

function Bidding({ roundData, requests, names, vendor, submit, award, locked }) {
  const { bids, deadline } = roundData;
  const products = consolidate(requests);
  const previous = bids.find(bid=>bid.vendor===vendor);
  const [draft,setDraft] = useState(previous || { vendor, rates:{}, days:2, freight:0, reference:'', terms:'' });
  const [review,setReview] = useState(false);
  const lowest = product => bids.filter(bid=>bid.rates[product.id]>0).sort((a,b)=>a.rates[product.id]-b.rates[product.id])[0];
  const cheapest = () => Object.fromEntries(products.map(product=>[product.id,lowest(product)?.vendor]));
  const [choices,setChoices] = useState(()=>roundData.awarded || cheapest());
  const groups = allocate(requests,bids,choices);
  const orderSum = orders => money(sum(orders.map(orderTotal)));
  const coverage = bid => products.filter(product=>bid.rates[product.id]>0).length;
  const change = patch=>setDraft({...draft,...patch});
  if (vendor) {
    const expired = locked || today > deadline;
    const subtotal = sum(products.map(product=>product.qty*(draft.rates[product.id] || 0)));
    const valid = draft.reference.trim() && draft.days > 0 && Number.isInteger(draft.days) && draft.freight != null && draft.freight >= 0 && coverage(draft);
    if (locked && !previous) return <Empty description="This round closed without a quotation from your account."/>;
    return <>
      <section className="proc-card">
        <Row title="Consolidated products" note={'Submit by ' + dateLabel(deadline)}><Tag>{expired?'Closed':previous?'Submitted':'Open'}</Tag></Row>
        {products.map(product=>{
          const rate = draft.rates[product.id];
          return <Row key={product.id} title={product.name} note={product.category+' · '+product.qty+' '+product.unit}>
            <Checkbox disabled={expired} checked={rate !== null} onChange={event=>change({rates:{...draft.rates,[product.id]:event.target.checked?undefined:null}})}>Available</Checkbox>
            <InputNumber aria-label={product.name} disabled={expired || rate===null} min={0.01} precision={2} prefix="₹" suffix={'/ '+product.unit}
              value={rate} onChange={value=>change({rates:{...draft.rates,[product.id]:value ?? undefined}})}/>
            <b>{rate ? money(rate*product.qty):'—'}</b>
          </Row>;
        })}
      </section>
      <section className="proc-card flow-pad"><h2>Delivery terms</h2>
        <fieldset disabled={expired}><Fields disabled={expired} value={draft} change={change} fields={[
          ['reference','Quotation reference','text',true],['freight','Freight per purchase order ₹','number',true],['days','Delivery days','number',true],['terms','Commercial terms']
        ]}/></fieldset>
      </section>
      <div className="proc-row proc-summary">
        <div><small>{coverage(draft)} of {products.length} quoted · Before freight</small><strong>{money(subtotal)}</strong></div>
        {!expired && <Button type="primary" disabled={!valid || products.some(item=>draft.rates[item.id]===undefined)} onClick={()=>submit(draft)}>{previous?'Update quote':'Submit quote'}</Button>}
      </div>
    </>;
  }
  if (!bids.length) return <Empty description="Waiting for invited suppliers to submit rates."/>;
  return <>
    <section className="proc-card flow-bids" style={{'--vendors':bids.length}}>
      <Row title="Supplier comparison" note="Freight applies once per purchase order.">
        <Button disabled={locked} onClick={()=>setChoices(cheapest())}>Select lowest rates</Button></Row>
      <div className="proc-matrix proc-heading"><b>Requested items</b>{bids.map(bid=>
        <div key={bid.vendor}><b>{names[bid.vendor]}</b><small>{coverage(bid)}/{products.length} quoted · {bid.days} days</small>
          <small>{bid.reference} · {money(bid.freight)} freight</small><small>{bid.terms}</small></div>)}</div>
      {products.map(product=><div className="proc-matrix" key={product.id}>
        <div><b>{product.name}</b><small>{product.qty} {product.unit}</small></div>
        {bids.map(bid=>{
          const price=bid.rates[product.id];
          return <button key={bid.vendor} disabled={locked || !price} aria-pressed={choices[product.id]===bid.vendor}
            onClick={()=>setChoices({...choices,[product.id]:bid.vendor})}>
            <span>{names[bid.vendor]}</span>
            {price ? <><b>{money(price)} / {product.unit}</b><small>{lowest(product)?.rates[product.id]===price?'Lowest · ':''}{money(price*product.qty)}</small></>:'Unavailable'}
          </button>;
        })}
      </div>)}
      <div className="proc-matrix proc-heading"><b>Full order</b>{bids.map(bid=>{
        const single=Object.fromEntries(products.map(product=>[product.id,bid.vendor]));
        const full=coverage(bid)===products.length;
        return <Button key={bid.vendor} disabled={locked || !full} onClick={()=>setChoices(single)}>
          <span className="proc-mobile-seller">{names[bid.vendor]}</span>{full?orderSum(allocate(requests,bids,single)):'Incomplete'}
        </Button>;
      })}</div>
    </section>
    {!locked && <div className="proc-row proc-summary"><div><small>{groups.length} {groups.length===1?'order':'orders'} · Including freight</small><strong>{orderSum(groups)}</strong></div>
      <Button type="primary" disabled={products.some(product=>!choices[product.id])} onClick={()=>setReview(true)}>Review award</Button></div>}
    <SidePanel open={review} title="Review award" onClose={()=>setReview(false)} okText="Issue orders" onOk={()=>award(groups,choices)}>
      <div className="proc-detail">{groups.map(group=><section key={group.request+group.vendor}>
        <h3>{names[group.vendor]} · {names[group.store]}</h3>
        <small>{[group.request,group.days+' days',group.terms].filter(Boolean).join(' · ')}</small>
        {group.lines.map(line=><Row key={line.id} title={line.name} note={line.qty+' '+line.unit}>{money(line.qty*line.rate)}</Row>)}
        <Row title="Freight">{money(group.freight)}</Row></section>)}
        <Row title="Total"><strong>{orderSum(groups)}</strong></Row></div>
    </SidePanel>
  </>;
}

function Stock({ rows, inspect, Register }) {
  const [selected,setSelected]=useState('');
  const [category,setCategory]=useState('All categories');
  const item=rows.find(row=>row.id===selected);
  return <>
    <div className="flow-actions"><Select aria-label="Category" value={category} options={options(['All categories',...new Set(rows.map(row=>row.category))])} onChange={setCategory}/></div>
    <Register rows={rows.filter(row=>category==='All categories'||row.category===category)} filters={['Low stock','In stock']} placeholder="Item, brand or supplier">
      {visible=><>
        <div className="proc-stock-grid proc-labels"><span>Item</span><span>Opening</span><span>Received</span><span>On order</span><span>On hand</span><span>Status</span></div>
        {visible.map(row=><button className="proc-stock-grid" key={row.id} onClick={()=>setSelected(row.id)}>
          <div><b>{row.name}</b><small>Min. {row.minimum} {row.unit}</small></div>
          <span data-label="Opening">{row.stock} {row.unit}</span><span data-label="Received">{row.received} {row.unit}</span>
          <span data-label="On order">{row.onOrder} {row.unit}</span><strong data-label="On hand">{row.balance} {row.unit}</strong>
          <div><Tag>{row.status}</Tag><ChevronRight size={16}/></div>
        </button>)}
      </>}
    </Register>
    <SidePanel open={!!item} title={item?.name} onClose={()=>setSelected('')} footer={null}>
      {item && <div className="proc-detail">
        <p>{item.id} · {item.category} · {item.brand} {item.spec}</p>
        <Row title="On hand">{item.balance} {item.unit}</Row>
        {item.links.map(({order,line})=><Row key={order.id} title={order.id} note={line.received+' received · '+remaining(line)+' '+item.unit+' due'}>
          <Button onClick={()=>{setSelected('');inspect(remaining(line)?'Receive goods':'Order details',order);}}>{remaining(line)?'Receive goods':'Details'}</Button>
        </Row>)}
      </div>}
    </SidePanel>
  </>;
}

function Reports({ orders, names }) {
  const vendors=[...new Set(orders.map(order=>order.vendor))];
  const lines=orders.flatMap(order=>order.lines);
  const categories=[...new Set(lines.map(line=>line.category))];
  return <>
    <section className="proc-card"><Row title="Procurement expenditure" note="All inventories · Sample period"><Print/></Row>
      {[['Order commitments',orderTotal],['Invoiced',billed],['Paid',paid],['Outstanding',due]].map(([label,metric])=>
        <Row key={label} title={label}><strong>{money(sum(orders.map(metric)))}</strong></Row>)}
    </section>
    <section className="proc-card"><Row title="Supplier balances"/>
      {vendors.map(id=>{
        const subset=orders.filter(order=>order.vendor===id);
        return <Row key={id} title={names[id]} note={subset.length+' orders · '+money(sum(subset.map(orderTotal)))+' committed'}>{money(sum(subset.map(due)))} due</Row>;
      })}
    </section>
    <section className="proc-card"><Row title="Category spend" note="Ordered value excluding freight"/>
      {categories.map(category=><Row key={category} title={category}>{money(total(lines.filter(line=>line.category===category)))}</Row>)}
    </section>
    <section className="proc-card"><Row title="Payment ledger"/>
      {orders.flatMap(order=>order.payments.map(entry=><Row key={order.id+entry.ref} title={entry.ref+' · '+entry.mode} note={order.id+' · '+entry.date+' · '+names[order.vendor]}>{money(entry.amount)}</Row>))}
    </section>
  </>;
}

function Notifications({ data, alerts, account, update, go }) {
  const [filter,setFilter]=useState('All');
  const preferences=data.preferences[account] || {};
  const mark = (id,remove=false) => update({alerts:data.alerts.flatMap(alert=>{
    if (alert.account!==account || (id && alert.id!==id)) return [alert];
    return remove?[]:[{...alert,read:true}];
  })});
  return <>
    <section className="proc-card"><Row title="Notification history">
      <Select value={filter} onChange={setFilter} options={options(['All','Unread','Requirements','Purchase orders','Invoices & payments'])}/>
      <Button onClick={()=>mark()}>Mark all read</Button></Row>
      {alerts.filter(alert=>filter==='All'||(filter==='Unread'?!alert.read:alert.page===filter)).map(alert=>
        <Row key={alert.id} title={alert.text} note={alert.read?'Read':'Unread'}>
          <Button onClick={()=>{mark(alert.id);go(alert.page);}}>Open</Button><Button onClick={()=>mark(alert.id,true)}>Remove</Button></Row>)}
      {!alerts.length && <Empty description="No notifications yet"/>}
    </section>
    <section className="proc-card"><Row title="Channel preferences" note="Preview delivery only"/>
      {['Requirements','Purchase orders','Invoices & payments'].map(event=><Row key={event} title={event}>
        <Checkbox.Group options={['Email','SMS']} value={preferences[event] ?? ['Email']}
          onChange={channels=>update({preferences:{...data.preferences,[account]:{...preferences,[event]:channels}}})}/>
      </Row>)}
    </section>
    <section className="proc-card"><Row title="Simulated delivery log"/>
      {data.logs.filter(log=>account==='Admin'||log.account===account).map(log=>
        <Row key={log.id} title={log.text} note={log.account+' · '+log.channels.join(', ')}/>)}
    </section>
  </>;
}

const view=new URLSearchParams(location.search).get('view');
export default function ProcurementFlow({ Register }) {
  const [data,setData]=useState(sampleData);
  const [role,setRole]=useState(view==='supplier'?'Supplier':view==='store'?'Store':'Admin');
  const [page,setPage]=useState(({orders:'Purchase orders',stock:'Stock',login:'Sign in',compare:'Compare quotations'})[view] || 'Overview');
  const [store,setStore]=useState('ST-10');
  const [vendor,setVendor]=useState('SUP-21');
  const [roundId,setRoundId]=useState('BID-81');
  const [panel,setPanel]=useState(null);
  const [userFilter,setUserFilter]=useState('All');
  const [search,setSearch]=useState('');
  const { message }=App.useApp();
  const admin=role==='Admin';
  const seller=role==='Supplier';
  const account=admin?'Admin':seller?vendor:store;
  const names=Object.fromEntries([...data.stores,...data.vendors].map(row=>[row.id,row.name]));
  const activeStores=data.stores.filter(row=>row.active);
  const activeVendors=data.vendors.filter(row=>row.active);
  const requests=data.requests.filter(row=>admin||row.store===store);
  const orders=data.orders.filter(order=>admin || (seller?order.vendor===vendor:order.store===store));
  const alerts=data.alerts.filter(alert=>alert.account===account);
  const roundData=data.rounds.find(row=>row.id===roundId);
  const entries=data.requests.filter(row=>roundData.requests.includes(row.id));
  const users=[{name:'Procurement administrator',type:'Admin',active:true,id:'Admin'},
    ...data.stores.map(row=>({...row,type:'Store'})),...data.vendors.map(row=>({...row,type:'Supplier'}))];
  const stock=data.items.map(item=>{
    const links=data.orders.filter(order=>order.store===store).flatMap(order=>order.lines.filter(line=>line.id===item.id).map(line=>({order,line})));
    const opening=store==='ST-10'?item.stock || 0:0;
    const received=round(sum(links.map(link=>link.line.received)));
    const balance=round(opening+received);
    return {...item,links,stock:opening,received,balance,onOrder:round(sum(links.map(link=>remaining(link.line)))),
      status:balance<item.minimum?'Low stock':'In stock',
      search:[item.name,item.id,item.brand,...links.flatMap(link=>[names[link.order.vendor],link.order.id])].join(' ')};
  });
  function go(next) {
    setPage(next);
    setPanel(null);
    window.scrollTo(0,0);
  }
  function switchRole(next) {
    setRole(next);
    go('Overview');
  }
  function update(patch,text,targets=[],destination='Requirements') {
    const events=[...new Set(targets)].map(target=>({
      id:crypto.randomUUID(),account:target,page:destination,text,read:false,
      channels:data.preferences[target]?.[destination] ?? ['Email']
    }));
    setData({...data,...patch,...(events.length?{
      alerts:[...events,...data.alerts],logs:[...events.filter(event=>event.channels.length),...data.logs]
    }:{})});
    if (text) message.success(text);
  }
  function navigate(next) {
    if (next==='Requirements' && seller) go('Quotations');
    else if (next==='Requirements' && !admin) go('Request history');
    else go(next);
  }
  function saveRecord(kind,record) {
    const records=data[kind];
    const prefix={stores:'ST-',vendors:'SUP-',items:'IT-'}[kind];
    const id=record.id || prefix+(300+records.length);
    if (!record.active && kind!=='items') {
      const replacement=records.find(row=>row.active && row.id!==record.id);
      if (!replacement) return message.warning('Keep one active account for the preview.');
      if (kind==='stores' && store===id) setStore(replacement.id);
      if (kind==='vendors' && vendor===id) setVendor(replacement.id);
    }
    const next=record.id?replace(records,record):[...records,{...record,id}];
    update({[kind]:next},'Details saved');
    if (page==='Register') { setVendor(id); switchRole('Supplier'); }
  }
  function submitRequest(request) {
    const id='REQ-'+(248+data.requests.length);
    update({requests:[{...request,id},...data.requests]},id+' submitted by '+names[store],['Admin']);
    go('Request history');
  }
  function decide(id,state,comment) {
    const request=data.requests.find(row=>row.id===id);
    update({requests:replace(data.requests,{...request,state,comment})},id+' · '+state,[admin?request.store:'Admin']);
  }
  function invite(batch) {
    const id='BID-'+(81+data.rounds.length);
    const ids=batch.map(row=>row.id);
    const round={id,requests:ids,deadline:data.period.end,bids:[]};
    update({rounds:[round,...data.rounds],requests:data.requests.map(row=>ids.includes(row.id)?{...row,state:'Invited'}:row)},
      id+' opened for quotations',activeVendors.map(row=>row.id));
    setRoundId(id);
    go('Compare quotations');
  }
  function submitBid(bid) {
    const bids=[...roundData.bids.filter(old=>old.vendor!==vendor),bid];
    update({rounds:replace(data.rounds,{...roundData,bids})},names[vendor]+' submitted '+bid.reference,['Admin']);
  }
  function award(groups,awarded) {
    const created=groups.map((group,index)=>({...group,id:'PO-'+(101+data.orders.length+index)}));
    update({orders:[...created,...data.orders],rounds:replace(data.rounds,{...roundData,closed:true,awarded}),
      requests:data.requests.map(row=>roundData.requests.includes(row.id)?{...row,state:'Ordered'}:row)},
      roundId+' · Purchase orders issued',created.flatMap(order=>[order.store,order.vendor]),'Purchase orders');
    go('Purchase orders');
  }
  function saveOrder(order) {
    const payment=panel.action==='Record payment';
    const text=payment?'Payment recorded':panel.action==='Dispatch'?'Dispatched':'Receipt confirmed';
    update({orders:replace(data.orders,order)},order.id+' · '+text,
      ['Admin',order.store,order.vendor].filter(target=>target!==account),payment?'Invoices & payments':'Purchase orders');
    setPanel(null);
  }
  const inspect=(action,order)=>setPanel({action,order:data.orders.find(row=>row.id===order.id)});
  const directory={Stores:'stores',Suppliers:'vendors',Catalogue:'items',Profile:'vendors',Register:'vendors'}[page];
  const metrics=admin?[
    ['Pending requests',requests.filter(row=>row.state==='Pending').length,'Requirements'],
    ['Open rounds',data.rounds.filter(row=>!row.closed).length,'Compare quotations'],
    ['Outstanding',money(sum(orders.map(due))),'Invoices & payments']
  ]:seller?[
    ['Open quotations',data.rounds.filter(row=>!row.closed).length,'Quotations'],
    ['To dispatch',orders.filter(row=>!row.dispatched && status(row)!=='Received').length,'Purchase orders'],
    ['Outstanding',money(sum(orders.map(due))),'Invoices & payments']
  ]:[
    ['Submitted requests',requests.length,'Request history'],['Low stock',stock.filter(row=>row.status==='Low stock').length,'Stock'],
    ['Open orders',orders.filter(row=>status(row)!=='Received').length,'Purchase orders']
  ];
  const scope=admin && page!=='Stock'?'All inventories':names[seller?vendor:store];
  return <div className="proc flow">
    <header className="proc-top">
      <img src="/nec-logo.png" width="40" alt=""/><strong>Hostel Management</strong><span>Procurement</span>
      <small>Prototype · Sample data</small>
      <Select aria-label="Preview role" options={options(Object.keys(navigation))} value={role} onChange={switchRole}/>
      <Badge count={alerts.filter(alert=>!alert.read).length}><Button aria-label="Notifications" icon={<Bell size={18}/>} onClick={()=>go('Notifications')}/></Badge>
    </header>
    <div className="proc-layout">
      <aside>
        <h3>{role} workspace</h3>
        <Select className="flow-mobile-menu" aria-label="Workspace page" options={options(navigation[role])}
          value={navigation[role].includes(page)?page:undefined} placeholder="Workspace menu" onChange={go}/>
        {(!admin || page==='Stock') && <Select className="flow-scope" aria-label="Account" options={options(seller?activeVendors:activeStores)}
          value={seller?vendor:store} onChange={id=>{if(seller) setVendor(id); else setStore(id);setPanel(null);}}/>}
        <nav>{navigation[role].map(label=>{
          const Icon=icons[label];
          return <button key={label} aria-current={page===label?'page':undefined} onClick={()=>go(label)}><Icon size={18}/>{label}</button>;
        })}</nav>
        <Button type="text" icon={<LogIn size={16}/>} onClick={()=>go('Sign in')}>Switch account</Button>
      </aside>
      <main key={role+page+account+store}>
        <WorkspaceContextHeader headingAs="h1" title={page==='Overview'?role+' overview':page} scope={scope}
          description={page==='Overview'?data.period.name+' · '+dateLabel(today):undefined}/>
        {page==='Overview' && <>
          <section className="proc-card supplier-summary">{metrics.map(([label,value,target])=>
            <button key={label} onClick={()=>go(target)}><span><small>{label}</small><strong>{value}</strong></span><ChevronRight size={18}/></button>)}</section>
          {!seller && <section className="proc-card">
            <Row title={admin?'Requests awaiting approval':'Recent requests'} note={'Window '+data.period.start+' – '+data.period.end}>
              <Button type="primary" onClick={()=>go(admin?'Requirements':'New request')}>{admin?'Review requests':'New request'}<ArrowRight size={16}/></Button></Row>
            {requests.filter(row=>!admin||row.state==='Pending').slice(0,4).map(row=>
              <Row key={row.id} title={row.id+' · '+names[row.store]} note={row.lines.length+' items · '+row.date}>
                <Tag>{row.state}</Tag><b>{money(total(row.lines))}</b></Row>)}
          </section>}
          {(seller||admin) && <section className="proc-card"><Row title={seller?'Quotation invitations':'Quotation rounds'}/>
            {data.rounds.map(row=><Row key={row.id} title={row.id+' · '+row.requests.join(', ')} note={'Deadline '+dateLabel(row.deadline)}>
              <Tag>{row.closed?'Closed':seller?row.bids.some(bid=>bid.vendor===vendor)?'Submitted':'Open':row.bids.length+' quotes'}</Tag>
              <Button onClick={()=>{setRoundId(row.id);go(seller?'Quotations':'Compare quotations');}}>{seller?'Review rates':'Compare'}</Button></Row>)}
          </section>}
          <section className="proc-card"><Row title="Purchase orders"><Button onClick={()=>go('Purchase orders')}>View all</Button></Row>
            {orders.slice(0,3).map(order=><Row key={order.id} title={order.id+' · '+names[seller?order.store:order.vendor]} note={order.lines.map(line=>line.name).join(', ')}>
              <StageBadge>{orderStage(order)}</StageBadge><b>{money(orderTotal(order))}</b></Row>)}
          </section>
        </>}
        {page==='Sign in' && <section className="proc-card flow-pad">
          <h2>Choose a sample account</h2>
          {Object.keys(navigation).map(name=><Row key={name} title={name}><Button onClick={()=>switchRole(name)}>Continue</Button></Row>)}
          <Button type="primary" onClick={()=>go('Register')}>Register supplier</Button>
        </section>}
        {directory && <Directory data={data} kind={directory} self={page==='Profile'?data.vendors.find(row=>row.id===vendor):null}
          registration={page==='Register'} save={record=>saveRecord(directory,record)}/>}
        {page==='Users' && <section className="proc-card">
          <div className="proc-tools"><Input placeholder="Search accounts" onChange={event=>setSearch(event.target.value)}/>
            <Select options={options(['All',...Object.keys(navigation)])} value={userFilter} onChange={setUserFilter}/></div>
          {users.filter(row=>(userFilter==='All'||userFilter===row.type)&&[row.name,row.email,row.contact].join(' ').toLowerCase().includes(search.toLowerCase())).map(row=>
            <Row key={row.id} title={row.name} note={[row.type,row.contact,row.email].filter(Boolean).join(' · ')}><Tag>{row.active?'Active':'Inactive'}</Tag></Row>)}
        </section>}
        {page==='Settings' && <Period data={data} update={update} remind={test=>update({},test?'Test reminder':'Request deadline '+data.period.end,test?['Admin']:activeStores.map(row=>row.id))}/>}
        {page==='New request' && <NewRequest data={data} store={store} submit={submitRequest}/>}
        {['Requirements','Request history'].includes(page) && <Requests rows={requests} admin={admin} names={names} decide={decide} invite={invite} Register={Register}/>}
        {['Quotations','Compare quotations'].includes(page) && <>
          <section className="proc-card"><Row title={roundData.requests.join(', ')} note={'Deadline '+dateLabel(roundData.deadline)}>
            <Select aria-label="Quotation round" options={data.rounds.map(row=>({label:row.id+(row.closed?' · Closed':''),value:row.id}))} value={roundId} onChange={setRoundId}/>
          </Row></section>
          <Bidding key={roundId} roundData={roundData} requests={entries} names={names} vendor={seller?vendor:null} submit={submitBid} award={award} locked={roundData.closed}/>
        </>}
        {page==='Purchase orders' && <PurchaseOrders orders={orders} names={names} role={role} inspect={inspect} go={go}/>}
        {page==='Invoices & payments' && <InvoicesAndPayments orders={orders} names={names} role={role} inspect={inspect} go={go}/>}
        {page==='Stock' && <Stock rows={stock} inspect={inspect} Register={Register}/>}
        {page==='Reports' && <Reports orders={orders} names={names}/>}
        {page==='Notifications' && <Notifications account={account} data={data} alerts={alerts} update={update} go={navigate}/>}
      </main>
    </div>
    {panel && <OrderPanel key={panel.order.id} {...panel} names={names} role={role} inspect={inspect} close={()=>setPanel(null)} save={saveOrder}/>}
  </div>;
}

