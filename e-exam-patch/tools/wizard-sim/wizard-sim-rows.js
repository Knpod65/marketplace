// Runs the wizard save path for many rows described in a JSON file (no emails; keys + cell values only).
// usage: ROWS_FILE=rows.json EEXAM_GAS_DIR=~/eexam-gas NODE_PATH=$(npm root -g) node wizard-sim-rows.js
// row: {key, format, mode, confirmed, dateKind:'number'|'text'|'empty', dateSerial, dateText, start, end, fileMode}
const {chromium}=require('playwright');const fs=require('fs');
const GAS=process.env.EEXAM_GAS_DIR||'gas';
const S=require('./server-vm.js');
const rows=JSON.parse(fs.readFileSync(process.env.ROWS_FILE||'rows.json','utf8'));
const CONC=Number(process.env.CONC||4);
const serialToDate=s=>new Date(Date.UTC(1899,11,30)+s*86400000-7*3600000); // local midnight, Asia/Bangkok
const session={sessionId:'2/2569-MID',name:'กลางภาค 2/2569',phase:'files',closeAt:'2026-12-13T00:00:00',filesCloseAt:'2026-12-29T23:59:00',legacy:false};
function build(r){
  const [term,code,sec,lab]=r.key.split('|');
  const cell=r.dateKind==='number'?serialToDate(r.dateSerial):(r.dateKind==='text'?r.dateText:'');
  const row={Section_Key:r.key,Status:'submitted',Exam_Mode:r.mode,Exam_Format:r.format||r.mode,Course_Code:code,Requested_Exam_Date:cell,
    Requested_Start_Time:r.start,Requested_End_Time:r.end,Schedule_Confirmed:r.confirmed,Responsible_Email:'instructor@example.test',
    Special_Instructions:'',Draft_Step:5,Wizard_Version:2,File_Mode:r.fileMode};
  const section={sectionKey:r.key,courseCode:code,sec:String(+sec),lab:String(+lab),sectionLabel:sec,courseTitle:'Course '+code,students:30,programCode:'X',
    instructorEmails:['instructor@example.test'],instructorNames:['อาจารย์ทดสอบ'],examDate:null,startTime:null,endTime:null};
  return {row,section};
}
async function runOne(browser,html,r){
  const {row,section}=build(r);const log=[];
  const dispatch=(fn,args)=>{switch(fn){
    case 'getUserProfile':return {active:true,roles:['instructor'],role:'instructor',email:'instructor@example.test',name:'อาจารย์ทดสอบ'};
    case 'getExamWindow':return {min:'2026-12-01',max:'2027-02-28',centralExamDates:[]};
    case 'getActiveExamSession':return session;
    case 'listMySections':return [Object.assign({},section,{status:row.Status,responsibleEmail:row.Responsible_Email,responsibleName:'ฉัน',examFormat:row.Exam_Format,examMode:row.Exam_Mode,files:[],phaseEditable:true,courseSchedule:null,wizard:S.wizardViewOfResponse_(row,section,{}),draftStep:5,wizardVersion:2,updatedAt:''})];
    case 'getSectionDetail':{const v=S.wizardViewOfResponse_(row,section,{});
      return {section,response:Object.assign({},row,{Responsible_Name:'ฉัน',Requested_Exam_Date:v.date,Requested_Start_Time:v.start,Requested_End_Time:v.end,File_Mode:v.fileMode||'',Shared_With_Sections:v.sharedSections,Exam_Question_Type:v.legacyExamType}),students:[],materials:[],latestMaterial:null,uploadPolicy:{maxBytes:10485760},audit:[]};}
    case 'saveExamResponse':{const p=args[1];log.push({sent:p.requestedExamDate});
      try{S.sanitizeExamPayload_(JSON.parse(JSON.stringify(p)));log.push('OK');return {ok:true};}catch(e){log.push('REJECT:'+e.message);throw e;}}
    default:return null;}};
  const ctx=await browser.newContext();const page=await ctx.newPage();
  await page.route('**/*',rt=>rt.request().url()==='http://eexam.test/'?rt.fulfill({contentType:'text/html',body:html}):rt.abort());
  await page.exposeFunction('__srv',async(fn,args)=>{if(fn!=='apiCall')return null;const [,name,a]=args;
    try{return {ok:true,data:JSON.parse(JSON.stringify(dispatch(name,a)||null))};}catch(e){return {ok:false,error:String(e.message)};}});
  await page.addInitScript(()=>{localStorage.setItem('eexam_session_token','T');
    const mk=()=>{let ok=null,bad=null;const t={};let px;t.withSuccessHandler=f=>{ok=f;return px};t.withFailureHandler=f=>{bad=f;return px};
      px=new Proxy(t,{get(t,p){if(p in t)return t[p];return (...a)=>{window.__srv(p,a).then(r=>ok&&ok(r)).catch(e=>bad&&bad(e));};}});return px;};
    window.google={script:{run:new Proxy({}, {get(_,p){return mk()[p];}})}};});
  await page.goto('http://eexam.test/');
  let result='NO_EDIT_BUTTON';
  try{
    await page.locator('button.edit-btn').first().click({timeout:6000});
    await page.getByRole('button',{name:'บันทึก',exact:true}).click({timeout:6000});
    await page.waitForTimeout(900);
    const toast=await page.evaluate(()=>document.body.innerText);
    result=log.includes('OK')?'SAVED':(log.find(x=>String(x).startsWith('REJECT'))||'NO_SAVE_CALL');
    if(/บันทึกข้อมูลเรียบร้อย/.test(toast)&&result!=='SAVED')result='TOAST_OK_BUT_'+result;
  }catch(e){result='ERR '+String(e.message).split('\n')[0];}
  await ctx.close();return {key:r.key,mode:r.mode,dateKind:r.dateKind,sent:(log.find(x=>x&&x.sent!==undefined)||{}).sent,result};
}
(async()=>{
  const browser=await chromium.launch();
  const html=fs.readFileSync(GAS+'/Index.html','utf8').replace("<?!= include('I18n') ?>",()=>fs.readFileSync(GAS+'/I18n.html','utf8'));
  const out=[];let i=0;
  await Promise.all(Array.from({length:CONC},async()=>{while(i<rows.length){const r=rows[i++];out.push(await runOne(browser,html,r));}}));
  await browser.close();
  const by={};out.forEach(o=>{const k=o.mode+' / '+o.dateKind+' -> '+o.result;by[k]=(by[k]||0)+1;});
  console.log(JSON.stringify(by,null,1));
  fs.writeFileSync(process.env.OUT_FILE||'sim_rows_result.json',JSON.stringify(out,null,1));
})();
