import { exitRequestTypes } from '../../../../shared/exitEvaluation';
import { startCampus, reconcileCampus } from '../../services/campusMonitor';
import useUnsavedChangesGuard from '../../hooks/useUnsavedChangesGuard';
import * as Brightness from 'expo-brightness';
import { useFocusEffect } from '@react-navigation/native';
import { Modal, AppState } from 'react-native';
import { Segments } from '../../components/common/ReferenceDesign';
import Touchable from '../../components/common/Touchable';
import { checkoutDateError, dateError } from '../../utils/exitDates';
import colors from '../../theme/colors';
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { ApprovalPath, Progress, RequestList, StudentRequestSummary, TripFields, TripPass, styles } from './StudentExitUI';
import Svg, { Path, Rect } from 'react-native-svg';
import qrcode from 'qrcode-generator';
import { ChevronDown, ChevronUp, DoorOpen, Info, ListChecks, Route, Square, SquareCheck, Utensils } from 'lucide-react-native';
import { StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import api from '../../api/api';
import Button from '../../components/common/Button';
import Card from '../../components/common/Card';
import Input from '../../components/common/Input';
import { Text } from '../../components/common/ReferenceDesign';
import { usePermissions } from '../../auth/PermissionContext';
import { useAuth } from '../../hooks/useAuth';
import { AppAlert, showNotice } from '../../utils/appAlert';
import { ApplicationList, TripContact } from '../../components/exit/RequestSections';
import { CardTitle, errorMessage, heading, label, Page, rowLayout, spacing, Timeline, useExitData } from './ExitUI';

const path='/student/exit-requests';
const load=async signal=>{
  const data=(await api.get(path,{signal})).data.data;
  if(!signal?.aborted)await reconcileCampus(data.requests).catch(()=>{});
  return data;
};
const applicationIcons={'Checkout':DoorOpen,'Gate pass':Route,'Mess reduction':Utensils};
const blank={requestType:'checkout_only',depart:'',returnAt:'',purpose:'',destination:'',reason:'',contact:''};
const parts=trip=>({...trip,depart:trip.depart.replace(' ','T'),returnAt:trip.returnAt.replace(' ','T')});
const validTrip=trip=>Object.values(trip).every(value=>value.trim())&&
  [trip.depart,trip.returnAt].every(value=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value));
const multipart={headers:{'Content-Type':'multipart/form-data'}};
const appendFile=(body,name,file)=>body.append(name,{uri:file.uri,name:file.name,type:file.mimeType||'application/octet-stream'});

async function pickFile(){
  const result=await DocumentPicker.getDocumentAsync({type:['application/pdf','image/png','image/jpeg'],copyToCacheDirectory:true});
  const file=!result.canceled&&result.assets[0];
  if(file?.size>5*1024*1024)throw new Error('Attach a file no larger than 5 MB.');
  return file;
}
function PassCard({row}) {
  const options=[['tripCode','Hostel'],['gatePassCode','College gate']].filter(([key])=>row[key]);
  const gateReady=!!(row.gate&&row.gatePassCode)||row.items.some(item=>item.name==='Gate pass'&&item.status==='Approved');
  const [selected,select]=useState(gateReady && row.gatePassCode && ['Currently outside','Overdue'].includes(row.status)?'gatePassCode':options[0][0]);
  const [full,open]=useState(false);
  const key=row[selected]?selected:options[0][0];
  useEffect(()=>{
    if(!full)return;
    const listener=AppState.addEventListener('change',s=>{if(s!=='active')open(false);});
    let active=true;
    const raised=Brightness.getBrightnessAsync().then(async previous=>{
      if(active){await Brightness.setBrightnessAsync(1);return previous;}
    }).catch(()=>undefined);
    return ()=>{active=false;listener.remove();raised.then(previous=>{
      if(previous!=null)return Brightness.setBrightnessAsync(previous);
    }).catch(()=>{});};
  },[full]);
  return <Card style={styles.center}>
    {options.length>1&&<Segments items={options} value={key} onChange={select}/>}
    <Text style={[label,{textAlign:'center'}]}>{key==='tripCode'?'Show at hostel checkout and check-in':'Show at the college gate'}</Text>
    <Touchable accessibilityRole="button" accessibilityLabel="Enlarge QR" onPress={()=>open(true)}>
      <TripQR value={row[key]}/>
    </Touchable>
    {row.gate&&row.gatePassCode&&<Text accessibilityLiveRegion="polite">Campus exit {row.gate.exit.mode} · Return {row.gate.entry.mode}
      {row.gate.nextTransition?' · Changes '+new Date(row.gate.nextTransition).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':''}</Text>}
    {key==='gatePassCode'&&!gateReady&&<Text>Gate pass approval is pending.</Text>}
    <Text style={styles.muted}>Tap the code to enlarge</Text>
    <Modal visible={full} onRequestClose={()=>open(false)}>
      <View style={{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:colors.card,gap:24}}>
        <Text style={heading}>{key==='tripCode'?'Hostel':'College gate'} · EX-{row.id}</Text>
        <TripQR value={row[key]} width={280}/>
        <Button onPress={()=>open(false)}>Close</Button>
      </View>
    </Modal>
  </Card>;
}

function TripQR({value,width=210}){
  const {size,path}=useMemo(()=>{
    const qr=qrcode(0,'M');qr.addData(value);qr.make();
    const count=qr.getModuleCount();
    let path='';
    for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
    return {size:count+8,path};
  },[value]);
  return <Svg width={width} height={width} viewBox={'0 0 '+size+' '+size} accessibilityLabel="Exit verification QR">
    <Rect width={size} height={size} fill="white"/><Path d={path} fill="black"/>
  </Svg>;
}

export function StudentExitList({navigation}) {
  const state=useExitData(load);
  const {can}=usePermissions();
  const {user}=useAuth();
  const [local,setLocal]=useState(null);
  useFocusEffect(React.useCallback(()=>{
    let active=true;
    AsyncStorage.getItem('exit-draft-v1:'+user?.userId).then(value=>{
      if(active)setLocal(JSON.parse(value));
    }).catch(()=>{if(active)setLocal(null);});
    return ()=>{active=false;};
  },[user?.userId]));
  const info=state.data&&{...state.data,draft:can('my-exit-requests','create')?(local||state.data.draft):null};
  return <Page {...state} footer={info?.ready&&!info.draft&&can('my-exit-requests','create')?
    <Button onPress={()=>navigation.navigate('ExitApply')}>Request to leave hostel</Button>:null}>
    {info&&<RequestList info={info} navigation={navigation}/>}
  </Page>;
}

export function StudentExitDetail({route,navigation}){
  const state=useExitData(load);
  const {can}=usePermissions();
  const [busy,setBusy]=useState(false);
  const row=state.data?.requests.find(request=>request.id===Number(route.params?.id));
  async function resubmit(item){
    try{
      const file=await pickFile();
      if(!file)return;
      setBusy(true);
      const form=new FormData();form.append('action','Document resubmitted');form.append('item',item);appendFile(form,item,file);
      await api.post(path+'/'+row.id+'/actions',form,multipart);
      await state.refresh();showNotice('Document resubmitted');
    }catch(error){showNotice('Could not upload document',errorMessage(error));}finally{setBusy(false);}
  }
  async function correct(details){
    try{
      setBusy(true);
      await api.post(path+'/'+row.id+'/actions',{action:'Details corrected',...details});
      await state.refresh();showNotice('Sent for approval again');
    }catch(error){showNotice('Could not save',errorMessage(error));}finally{setBusy(false);}
  }
  function cancel(){
    AppAlert.alert('Cancel EX-'+row.id+'?','This cancels the exit and its linked applications.',[
      {text:'Keep request',style:'cancel'},{text:'Cancel request',style:'destructive',onPress:async()=>{
        try{setBusy(true);await api.delete(path+'/'+row.id);navigation.goBack();showNotice('Request cancelled');}
        catch(error){showNotice('Could not cancel',errorMessage(error));}finally{setBusy(false);}
      }},
    ]);
  }
  return <Page {...state}>
    {state.data&&!row&&<Text>This request is unavailable.</Text>}
    {row&&<>
      <StudentRequestSummary row={row}/>
      {row.campus&&can('my-exit-requests','create')&&<Card style={spacing}>
        <Text>After verification, the app checks for campus exits and rechecks GPS every {row.interval} minutes until hostel check-in or exit. Allow background location for automatic checks. Your phone may delay them.</Text>
        <Button loading={busy} onPress={async()=>{
          setBusy(true);
          try{const message=await startCampus(row.id);await state.refresh();showNotice(message);}
          catch(error){showNotice('Campus verification failed',error.response?.data?.message||error.message);}
          finally{setBusy(false);}
        }}>Confirm I’m inside campus</Button>
      </Card>}
      {(row.tripCode||row.gatePassCode)&&!['Completed','Checkout expired','Cancelled','Rejected'].includes(row.status)&&<PassCard row={row}/>}
      <TripContact trip={row.trip}/>
      <ApplicationList items={row.items.map(item=>({key:item.name,name:item.name,
        status:row.status==='Cancelled'?'Cancelled':item.status,
        detail:item.status==='Pending'&&row.status!=='Cancelled'?'Awaiting '+item.approvers:null,
        feedback:item.feedback,
        children:item.status==='Correction required'&&can('my-exit-requests','create')?
          <Button variant="secondary" loading={busy} onPress={()=>resubmit(item.name)}>Upload corrected document</Button>:null}))}/>
      {row.status==='Correction required'&&can('my-exit-requests','create')&&<CorrectDetails key={row.id} trip={row.trip} busy={busy} onSave={correct}/>}
      <Timeline events={[{action:'Request submitted',at:row.createdAt,actor:'You'},...(row.history||[]),...(row.cancelledAt&&!row.history?.some(e=>['Closed','Checkout undone'].includes(e.action))?[{action:'Cancelled',at:row.cancelledAt,actor:'You'}]:[])]}/>
      {['Pending','Correction required','Ready for checkout'].includes(row.status)&&can('my-exit-requests','delete')&&<Button variant="ghost" loading={busy} onPress={cancel}>Cancel request</Button>}
    </>}
  </Page>;
}

function CorrectDetails({trip,busy,onSave}){
  const [details,setDetails]=useState({destination:trip.destination,contact:trip.contact,reason:trip.reason});
  const [open,toggle]=useState(false);
  if(!open)return <Button variant="secondary" onPress={()=>toggle(true)}>Correct trip details</Button>;
  return <Card style={{padding:16,gap:12}}>
    <Text style={{color:colors.mutedText,lineHeight:20}}>Changes go for approval again. To change dates or purpose, cancel and apply again.</Text>
    {[['destination','Destination',200],['contact','Contact number',20],['reason','Reason',1000]].map(([key,title,max])=><View key={key} style={{gap:4}}>
      <Text style={{fontSize:13,fontWeight:'700'}}>{title}</Text>
      <Input accessibilityLabel={title} value={details[key]} maxLength={max} multiline={key==='reason'}
        keyboardType={key==='contact'?'phone-pad':'default'} onChangeText={value=>setDetails({...details,[key]:value})}/>
    </View>)}
    <Button loading={busy} disabled={!Object.values(details).every(value=>value.trim())} onPress={()=>onSave(details)}>Send for approval</Button>
    <Button variant="ghost" disabled={busy} onPress={()=>toggle(false)}>Close</Button>
  </Card>;
}
function ApprovalGuide({trip,hours,open,onToggle}){
  const {depart,returnAt,purpose,requestType}=parts(trip);
  const valid=!!(depart&&returnAt&&returnAt>depart);
  const [guide,setGuide]=useState(null);
  useEffect(()=>{
    setGuide(null);
    if(!valid)return;
    let active=true;
    const timer=setTimeout(async()=>{
      try{
        const response=await api.post(path+'/preview',{guide:true,depart,returnAt,purpose,requestType});
        if(active)setGuide(response.data.data);
      }catch{if(active)setGuide({error:'Preview unavailable. Continue to check the required approvals.'});}
    },300);
    return ()=>{active=false;clearTimeout(timer);};
  },[depart,returnAt,purpose,requestType,valid]);
  if(!hours)return null;
  const summary=guide?.routes?.length?guide.routes.map(route=>route.name+': '+route.approvers).join('; ')
    :valid?'Checking approvals…':'Choose your dates to see who approves.';
  return <Disclosure icon={Route} title="Who approves this exit" summary={summary} open={open} onToggle={onToggle}>
    <View accessibilityLiveRegion="polite" style={guideStyles.list}>
      {guide?.error?<Text style={styles.muted}>{guide.error}</Text>:guide?<>
        <View style={guideStyles.row}>
          <View style={guideStyles.rowText}>
            <Text style={guideStyles.rowTitle}>Tutor approval for checkout</Text>
            {!!guide.tutorReason&&<Text style={styles.muted}>{guide.tutorReason}</Text>}
          </View>
          <Text style={[guideStyles.pill,guide.tutor?guideStyles.pillOn:guideStyles.pillOff]}>{guide.tutor?'Required':'Not required'}</Text>
        </View>
        {guide.routes.map(route=><View key={route.name} style={guideStyles.row}>
          <View style={guideStyles.rowText}>
            <Text style={guideStyles.rowTitle}>{route.name}</Text>
            <Text style={guideStyles.approvers}>{route.approvers}</Text>
            {!!route.why&&<Text style={styles.muted}>{route.why}</Text>}
          </View>
          {route.optional&&<Text style={[guideStyles.pill,guideStyles.pillOff]}>Optional</Text>}
        </View>)}
        {!purpose&&<Text style={guideStyles.hint}>Select a purpose to see every approval step.</Text>}
      </>:<Text style={styles.muted}>{valid?'Checking approvals…':depart&&returnAt?'Choose a return time after departure.':hours.rule}</Text>}
    </View>
    <View style={guideStyles.hours}>
      <Text style={guideStyles.rowTitle}>College hours (IST)</Text>
      {valid&&<Text style={styles.muted}>{hours.rule}</Text>}
      <View style={guideStyles.hoursRow}><Text style={styles.muted}>Monday to Friday</Text><Text style={guideStyles.hoursValue}>{hours.weekdays}</Text></View>
      <View style={guideStyles.hoursRow}><Text style={styles.muted}>Saturday</Text><Text style={guideStyles.hoursValue}>{hours.saturday}</Text></View>
      {!!hours.exceptions&&<Text style={guideStyles.hint}>{hours.exceptions}</Text>}
    </View>
  </Disclosure>;
}

// A card whose header names what is inside; tapping it shows or hides the details.
function Disclosure({icon:Icon,title,summary,open,onToggle,children}){
  const Chevron=open?ChevronUp:ChevronDown;
  return <Card style={guideStyles.card}>
    <Touchable accessibilityRole="button" accessibilityState={{expanded:open}} accessibilityLabel={title}
      onPress={onToggle} style={guideStyles.head}>
      <View style={guideStyles.icon}><Icon size={18} color={colors.primary}/></View>
      <View style={guideStyles.rowText}>
        <Text accessibilityRole="header" style={guideStyles.title}>{title}</Text>
        {!open&&!!summary&&<Text style={styles.muted} numberOfLines={2}>{summary}</Text>}
      </View>
      <Chevron size={20} color={colors.mutedText}/>
    </Touchable>
    {open&&<View style={guideStyles.body}>{children}</View>}
  </Card>;
}

const guideStyles=StyleSheet.create({
  card:{padding:0,borderRadius:16,overflow:'hidden'},
  head:{flexDirection:'row',alignItems:'center',gap:12,padding:16,minHeight:56},
  icon:{width:36,height:36,borderRadius:10,backgroundColor:colors.primarySoft,alignItems:'center',justifyContent:'center'},
  title:{fontSize:16,lineHeight:22,fontWeight:'700',color:colors.text},
  body:{gap:16,paddingHorizontal:16,paddingBottom:16,borderTopWidth:1,borderColor:colors.border,paddingTop:16},
  list:{gap:12},
  row:{flexDirection:'row',alignItems:'flex-start',gap:12},
  rowText:{flex:1,minWidth:0,gap:2},
  rowTitle:{fontSize:15,lineHeight:21,fontWeight:'600',color:colors.text},
  approvers:{fontSize:14,lineHeight:20,color:colors.primary,fontWeight:'600'},
  pill:{fontSize:12,lineHeight:16,fontWeight:'600',borderRadius:999,paddingHorizontal:10,paddingVertical:4,overflow:'hidden'},
  pillOn:{color:colors.primary,backgroundColor:colors.primarySoft},
  pillOff:{color:colors.mutedText,backgroundColor:colors.surface},
  hours:{gap:6,padding:12,borderRadius:12,backgroundColor:colors.surface},
  hoursRow:{flexDirection:'row',justifyContent:'space-between',gap:12},
  hoursValue:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.text,textAlign:'right',flexShrink:1},
  hint:{fontSize:13,lineHeight:18,color:colors.mutedText},
  rule:{flexDirection:'row',alignItems:'flex-start',gap:10},
  check:{flexDirection:'row',alignItems:'center',gap:10,minHeight:48},
});

export function StudentExitApply({navigation}){
  const {user}=useAuth();
  const {can}=usePermissions();
  const key='exit-draft-v1:'+user?.userId;
  const state=useExitData(load);
  const [trip,setTrip]=useState(null);
  const [validate,setValidate]=useState(false);
  const [step,setStep]=useState(0);
  const [rulesOpen,setRulesOpen]=useState(false);
  const [guideOpen,setGuideOpen]=useState(false);
  const [evaluation,setEvaluation]=useState(null);
  const [optional,setOptional]=useState([]);
  const [files,setFiles]=useState({});
  const previewRevision=React.useRef(0);
  const [submitted,setSubmitted]=useState(null);
  useUnsavedChangesGuard(!submitted && Object.keys(files).length>0,()=>setFiles({}),
    'Exit details are saved on this device. You will need to attach your files again.');
  useEffect(()=>{
    if(submitted)navigation.replace('ExitStudentDetail',{id:submitted});
  },[submitted,navigation]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    if(trip||!state.data)return;
    let active=true;
    AsyncStorage.getItem(key).then(value=>{
      let local;
      try{local=JSON.parse(value);}catch{}
      if(active)setTrip({...blank,...(local||state.data.draft)});
    }).catch(()=>{if(active)setTrip({...blank,...state.data.draft});});
    return ()=>{active=false;};
  },[key,trip,state.data]);
  const applications=(evaluation?.items||[]).filter(item=>item.name==='Checkout'||
    (item.name==='Gate pass'&&trip?.requestType==='checkout_and_gate_pass')||
    (item.name==='Mess reduction'&&['Optional','Automatic','Required'].includes(item.status)));
  const selected=applications.filter(item=>['Required','Automatic'].includes(item.status)||optional.includes(item.name));
  const missing=selected.some(item=>item.document&&!files[item.name]);
  function update(field,value){
    previewRevision.current++;
    const next={...trip,[field]:value};
    setRulesOpen(false);setTrip(next);setEvaluation(null);setOptional([]);setFiles({});setError('');
    AsyncStorage.setItem(key,JSON.stringify(next)).catch(()=>showNotice('Could not save draft on this device'));
  }
  async function proceed(){
    setBusy(true);setError('');
    try{
      if(step===0){
        setValidate(true);
        const issue=checkoutDateError(trip.depart)||dateError(trip.returnAt,trip.depart);
        if(issue)throw new Error(issue);
        if(!validTrip(parts(trip)))throw new Error('Complete all exit details and select the departure time and expected return.');
        const revision=++previewRevision.current;
        const result=(await api.post(path+'/preview',parts(trip))).data.data;
        if(revision===previewRevision.current){setEvaluation(result);setStep(1);}
      }else {
        const issue=checkoutDateError(trip.depart);
        if(issue){setStep(0);throw new Error(issue);}
        const form=new FormData();form.append('payload',JSON.stringify({trip:parts(trip),version:evaluation.version,optional}));
        for(const item of selected)if(files[item.name])appendFile(form,item.name,files[item.name]);
        const result=(await api.post(path,form,multipart)).data.data;
        await AsyncStorage.removeItem(key).catch(()=>{});
        setSubmitted(result.id);
        showNotice('Request EX-'+result.id+' submitted');
      }
    }catch(error){if(error.response?.status===409)setStep(0);setError(errorMessage(error));}
    finally{setBusy(false);}
  }
  async function save(){
    setBusy(true);
    try{await api.post(path+'/draft',parts(trip));showNotice('Draft saved','Attach files again when you resume.');navigation.goBack();}
    catch(error){setError(errorMessage(error));}finally{setBusy(false);}
  }
  if(!state.data?.ready||!can('my-exit-requests','create'))return <Page {...state}>
    {!!state.data&&<Text>{state.data.message||'New requests are unavailable for this hostel.'}</Text>}
  </Page>;
  if(!trip)return <Page loading/>;
  return <Page key={step} error={error||state.error} footer={<>
    {step===1&&!!missing&&<Text style={{textAlign:'center',color:colors.warning,fontWeight:'600'}}>Attach the required documents to submit.</Text>}
    <View style={rowLayout}>
      {step>0&&<Button variant="secondary" disabled={busy} onPress={()=>{setError('');setStep(step-1);}}>Back</Button>}
      <Button style={{flexGrow:1,flexBasis:150}} loading={busy} disabled={step===1&&Boolean(missing||evaluation?.blocked)} onPress={proceed}>
        {step===1?'Submit request':'Continue'}
      </Button>
    </View>
    {step===0&&<Button variant="ghost" disabled={busy||!!Object.keys(files).length} onPress={save}>Save exit details to my account</Button>}
  </>}>
    <Progress step={step}/>
    {step===0&&<TripFields validate={validate} trip={trip} update={update} busy={busy} purposes={state.data.purposes} guide={<ApprovalGuide trip={trip} hours={state.data.collegeGuide} open={guideOpen} onToggle={()=>setGuideOpen(open=>!open)}/>}/>}
    {step===1&&<TripPass light trip={trip} onEdit={busy?undefined:()=>{setError('');setStep(0);}}>
      <View style={{gap:4,borderTopWidth:1,borderColor:colors.border,paddingTop:12}}>
        <Text style={label}>{exitRequestTypes[trip.requestType]} · {trip.contact}</Text>
        <Text style={styles.muted}>{trip.reason}</Text>
      </View>
    </TripPass>}
    {step===1&&!!evaluation.gateApproval&&<Text style={styles.muted}>Expected campus scans: exit {evaluation.details['Campus exit']}, return {evaluation.details['Campus return']}. Security checks the actual time in IST.</Text>}
    {step===1&&!!evaluation.blocked&&<Text style={styles.warning} accessibilityRole="alert">{evaluation.blocked}</Text>}
    {step>0&&<ApprovalPath applications={selected}/>}
    {step>0&&<Card style={styles.section}>
      <Text style={heading}>Applications for this exit</Text>
      {applications.map(item=>{
        const included=selected.includes(item);
        const available=included||item.status==='Optional';
        const explanation={
          Disabled:'Not required for this exit.',
          Blocked:'Restricted by your hostel for these dates.',
          Ineligible:evaluation.reasons.find(reason=>reason.startsWith('Reduction needs'))||'This exit does not meet the eligibility rules.',
        }[item.status];
        return <View key={item.name} style={styles.line}>
          <CardTitle title={item.name} status={item.name==='Mess reduction'||item.status==='Blocked'?item.status:null} icon={applicationIcons[item.name]}/>
          {available?<Text style={styles.muted}>{item.approvers==='No approval stage'?'No approval needed':
            <>Approval by <Text style={label}>{item.approvers}</Text></>}</Text>:<Text style={styles.muted}>{explanation}</Text>}
          {item.name==='Checkout'&&!!evaluation.guide?.tutor&&<Text style={styles.muted}>{evaluation.guide.tutorReason}</Text>}
          {step===1&&item.status==='Optional'&&<Touchable accessibilityRole="checkbox" accessibilityState={{checked:included}} style={guideStyles.check} disabled={busy} onPress={()=>
            setOptional(current=>current.includes(item.name)?current.filter(name=>name!==item.name):[...current,item.name])}>
            {included?<SquareCheck size={20} color={colors.primary}/>:<Square size={20} color={colors.mutedText}/>}<Text>Include {item.name}</Text></Touchable>}
          {!!item.document&&available&&<View style={[styles.inset,included&&!files[item.name]&&{borderWidth:2,borderStyle:'dashed',borderColor:colors.warning}]}>
            <Text style={label}>{included?'Required document':'Required if included'}: {item.document}</Text>
            <Text style={styles.muted}>{files[item.name]?.name||'PDF, PNG or JPEG, up to 5 MB'}</Text>
            {step===1&&included&&<Button variant="secondary" disabled={busy} onPress={async()=>{
              try{const file=await pickFile();if(file)setFiles(current=>({...current,[item.name]:file}));}catch(error){setError(errorMessage(error));}
            }}>{files[item.name]?'Replace document':'Attach document'}</Button>}
          </View>}
          {included&&item.name==='Mess reduction'&&evaluation.days!=null&&
            <Text style={styles.muted}>Estimated absence: {evaluation.days} days. Actual credit depends on verified movement.</Text>}
        </View>;
      })}
    </Card>}
    {step===1&&evaluation.reasons.length>0&&<Disclosure icon={ListChecks} title="How your hostel rules apply"
      summary={evaluation.reasons.length===1?'1 rule applies to this exit':evaluation.reasons.length+' rules apply to this exit'}
      open={rulesOpen} onToggle={()=>setRulesOpen(open=>!open)}>
      {evaluation.reasons.map((reason,index)=><View key={index} style={guideStyles.rule}>
        <Info size={16} color={colors.mutedText} style={{marginTop:2}}/>
        <Text style={[styles.muted,{flex:1}]}>{reason}</Text>
      </View>)}
    </Disclosure>}
  </Page>;
}
