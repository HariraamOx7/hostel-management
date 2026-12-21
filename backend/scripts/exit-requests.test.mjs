import test from 'node:test';
import assert from 'node:assert/strict';
import {User,Hostel,Enrollment,HostelWorkflowSettings,Leave,Outpass,sequelize} from '../models/index.js';
import {ExitRequest,ExitItem,ExitTask,ExitEvent} from '../models/exitRequest.js';
import {previewExit, submitExit, listExits} from '../controllers/exitRequestController.js';
import {weeklyRows} from '../../shared/exitEvaluation.js';
import {validateHostelExitPolicy} from '../../shared/hostelExitPolicy.js';
import {defaults} from '../../frontend/src/components/workflow/simulation.js';

test('assigned hostel across colleges, unpublished hostel, stale revision and linked submission',async t=>{
  const stub=(obj,key,fn)=>t.mock.method(obj,key,fn);
  const trip={requestType:'checkout_and_gate_pass',depart:'2099-01-10T09:00',returnAt:'2099-01-14T10:00',contact:'9876543210',purpose:'Medical',reason:'Appointment',destination:'Salem'};
  stub(Date,'now',()=>Date.parse('2099-01-10T02:00:00Z'));
  const user={userId:7,hostel_id:3};
  const config={...defaults(),events:[]};
  const published=validateHostelExitPolicy({...config,weekly:weeklyRows(config),officers:{},rules:[
    {id:'test',name:'Block checkout',block:true,enabled:true,dept:'All',student:'8',batch:'All',
      from:'2099-01-10',until:'2099-01-10',target:'Checkout'}
  ]});
  const policies={nec:{policy:{...published,limit:1}},hostel:{policy:published}};
  let college='nec', saved;
  stub(User,'findByPk',async()=>({...user,resident_type:'student'}));
  stub(Enrollment,'findOne',async()=>({college,status:'active'}));
  stub(Hostel,'findByPk',async id=>({id,name:'Hostel '+id}));
  stub(HostelWorkflowSettings,'findByPk',async id=>{
    assert.equal(id,3);
    return {revision:4,configuration:{hostel_exit:policies}};
  });
  stub(ExitItem,'upsert',async()=>{});
  stub(ExitTask,'upsert',async()=>{});
  stub(ExitEvent,'count',async()=>0);
  stub(ExitEvent,'bulkCreate',async()=>{});
  stub(ExitRequest,'findAll',async()=>[]);
  stub(ExitRequest,'create',async row=>{saved=row;return {...row,id:42};});
  stub(ExitRequest,'destroy',async()=>1);
  stub(Outpass,'count',async()=>0);
  stub(Leave,'count',async()=>0);
  stub(sequelize,'transaction',async cb=>cb({LOCK:{UPDATE:'UPDATE'}}));
  async function call(fn,body){
    const res={code:200,status(n){this.code=n;return this;},json(data){this.body=data;}};
    await fn({user,body},res);
    return res;
  }
  const tomorrow={...trip,depart:'2099-01-11T09:00'};
  assert.equal((await call(previewExit,tomorrow)).code,409);
  assert.equal((await call(submitExit,{payload:JSON.stringify({trip:tomorrow,version:4})})).code,409);
  assert.equal(saved,undefined);
  assert.equal((await call(previewExit,{...trip,college:'lapc',hostel_id:8})).body.data.blocked,'');
  const checkoutOnly={...trip,requestType:'checkout_only'};
  const onlyPreview=(await call(previewExit,checkoutOnly)).body.data;
  assert.equal(onlyPreview.items.find(i=>i.name==='Gate pass').status,'Disabled');
  assert.equal(onlyPreview.guide.routes.some(i=>i.name==='Gate pass'),false);
  assert.equal((await call(previewExit,trip)).body.data.items.find(i=>i.name==='Gate pass').status,'Required');
  assert.equal((await call(previewExit,{...trip,requestType:'gate_only'})).code,400);
  const guide=(await call(previewExit,{guide:true,depart:trip.depart,returnAt:trip.returnAt,purpose:trip.purpose,requestType:trip.requestType})).body.data;
  assert.equal(guide.tutor,true);
  assert.equal(guide.routes[0].approvers,'Tutor → Warden');
  assert.equal(guide.routes.some(r=>r.name==='Leave letter'),false);
  assert.equal(guide.routes.find(r=>r.name==='Mess reduction').optional,true);
  assert.equal(guide.resolved,undefined);
  college='lapc';
  assert.equal((await call(previewExit,trip)).body.data.blocked,'');
  published.rules[0].student='7';
  assert.match((await call(previewExit,trip)).body.data.blocked,/Checkout is required but blocked/);
  published.rules[0].student='8';
  const submit=version=>call(submitExit,{payload:JSON.stringify({trip,version,optional:['Mess reduction']})});
  assert.equal((await submit(3)).code,409);
  assert.equal(saved,undefined);
  const pilot=process.env.HOSTEL_EXIT_PILOT_HOSTELS;
  process.env.HOSTEL_EXIT_PILOT_HOSTELS='1,2';
  try{
    assert.equal((await call(listExits)).body.data.ready,false);
    assert.equal((await submit(4)).code,409);
    assert.equal(saved,undefined);
    process.env.HOSTEL_EXIT_PILOT_HOSTELS='2, 3';
    assert.equal((await submit(4)).body.data.id,42);
  }finally{
    if(pilot===undefined)delete process.env.HOSTEL_EXIT_PILOT_HOSTELS;
    else process.env.HOSTEL_EXIT_PILOT_HOSTELS=pilot;
  }
  assert.equal(saved.college,'lapc');
  assert.deepEqual(saved.items.find(i=>i.name==='Checkout').current,['Tutor']);
  assert.equal(saved.items.some(i=>i.name==='Leave letter'),false);
  assert.equal(saved.snapshot.tutorRequired,true);
  assert.ok(saved.items.some(i=>i.name==='Mess reduction'));
  assert.equal(saved.items.find(i=>i.name==='Gate pass').requirement,'Required');
  assert.equal(saved.trip.requestType,'checkout_and_gate_pass');
  const onlySubmit=await call(submitExit,{payload:JSON.stringify({trip:checkoutOnly,version:4,optional:['Gate pass']})});
  assert.equal(onlySubmit.code,200);
  assert.deepEqual(saved.items.map(i=>i.name),['Checkout']);
  assert.equal(saved.trip.requestType,'checkout_only');
  college='nec';
  delete policies.hostel;
  assert.equal((await call(listExits)).body.data.ready,false);
  assert.equal((await submit(4)).code,409);
});

test('student guide explains parent, tutor and gate review without exposing other residents or policy fields',async()=>{
  const {approvalGuide}=await import('../../shared/exitGuidance.js');
  const {convertExit}=await import('../../shared/exitWorkflowV2.js');
  const base=defaults();
  base.matrix[0][0]='Approve';
  base.weekly=weeklyRows(base);
  const student={id:'42'};
  const weekend={depart:'2027-01-02T17:15',returnAt:'2027-01-04T10:00',purpose:'Home visit'};
  for(const p of [base,convertExit(base)]){
    const preview=approvalGuide(p,weekend,student);
    assert.match(preview.tutorReason,/return falls within college hours on Mon/);
    assert.equal(preview.routes[0].approvers,'Parent → Tutor → Warden');
    assert.match(preview.routes[0].why,/Parent and Warden/);
    const early=approvalGuide(p,{...weekend,returnAt:'2027-01-04T07:00'},student);
    assert.equal(early.tutor,false);
    assert.equal(early.routes[0].approvers,'Parent → Warden');
    const weekday=approvalGuide(p,{...weekend,depart:'2027-01-04T09:00'},student);
    assert.match(weekday.routes.find(i=>i.name==='Gate pass').why,/8:30 am/);
    assert.deepEqual(approvalGuide(p,{...weekend,purpose:''},student).routes,[]);
    assert.doesNotMatch(JSON.stringify(preview),/matrix|ruleId|exceptionIds|staffId/);
  }
});
