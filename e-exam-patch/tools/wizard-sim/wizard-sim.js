const {chromium}=require('playwright');const fs=require('fs');
const GAS=process.env.EEXAM_GAS_DIR||'gas';const OUT=process.env.OUT_DIR||'.';
const S=require('./server-vm.js');
const scenario=process.argv[2]||'after';           // before = cell is text, after = real date
const cellDate = scenario==='before' ? '20/01/2027' : new Date('2027-01-19T17:00:00.000Z');
const KEY='2/2569-MID|127205|001|000';
const row={Section_Key:KEY,Status:'submitted',Exam_Mode:'central',Exam_Format:'central',Course_Code:'127205',
 Requested_Exam_Date:cellDate,Requested_Start_Time:'12:00',Requested_End_Time:'15:00',Schedule_Confirmed:'เลือกวัน/เวลาเอง',
 Responsible_Email:'instructor@example.test',Special_Instructions:'',Draft_Step:5,Wizard_Version:2,Answer_Sheets_Needed:'',File_Mode:'later'};
const section={sectionKey:KEY,courseCode:'127205',sec:'001',lab:'000',sectionLabel:'001',courseTitle:'Politics and Local Government',students:77,programCode:'GOV',
 instructorEmails:['instructor@example.test'],instructorNames:['อาจารย์ทดสอบ'],examDate:null,startTime:null,endTime:null};
const session={sessionId:'2/2569-MID',name:'กลางภาค 2/2569',phase:'files',closeAt:'2026-12-13T00:00:00',filesCloseAt:'2026-12-29T23:59:00',openAt:'2026-12-01T00:00:00',legacy:false};
const log=[];
function dispatch(fn,args){
  switch(fn){
   case 'getUserProfile':return {active:true,roles:['instructor'],role:'instructor',email:'instructor@example.test',name:'อาจารย์ทดสอบ'};
   case 'getExamWindow':return {min:'2026-12-01',max:'2027-02-28',centralExamDates:[]};
   case 'getActiveExamSession':return session;
   case 'listMySections':return [Object.assign({},section,{status:row.Status,responsibleEmail:row.Responsible_Email,responsibleName:'ฉัน',examFormat:'central',examMode:'central',files:[],phaseEditable:true,
      courseSchedule:null,wizard:S.wizardViewOfResponse_(row,section,{}),draftStep:5,wizardVersion:2,updatedAt:'15/12/2026 11:25'})];
   case 'getSectionDetail':{
     const v=S.wizardViewOfResponse_(row,section,{});
     return {section,response:Object.assign({},row,{Responsible_Name:'ฉัน',Requested_Exam_Date:v.date,Requested_Start_Time:v.start,Requested_End_Time:v.end,File_Mode:v.fileMode||'',Shared_With_Sections:v.sharedSections,Exam_Question_Type:v.legacyExamType}),
       students:[],materials:[],latestMaterial:null,uploadPolicy:{maxBytes:10485760},audit:[]};}
   case 'saveExamResponse':{
     const payload=args[1];log.push({payload});
     try{const clean=S.sanitizeExamPayload_(JSON.parse(JSON.stringify(payload)));log.push({serverAccepted:true,requestedExamDate:clean.requestedExamDate});return {ok:true};}
     catch(e){log.push({serverRejected:e.message});throw e;}}
   default:log.push({unmocked:fn});return null;
  }
}
(async()=>{
  const browser=await chromium.launch();const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1});
  const i18n=fs.readFileSync(GAS+'/I18n.html','utf8');
  const html=fs.readFileSync(GAS+'/Index.html','utf8').replace("<?!= include('I18n') ?>",()=>i18n);
  await page.route('**/*',r=>{const u=r.request().url();if(u==='http://eexam.test/')return r.fulfill({contentType:'text/html',body:html});return r.abort();});
  await page.exposeFunction('__srv',async(fn,args)=>{ // apiCall(token,fn,args) / others
    try{
      if(fn==='apiCall'){const [tok,name,a]=args;try{return {ok:true,data:JSON.parse(JSON.stringify(dispatch(name,a)||null))};}catch(e){return {ok:false,error:String(e.message)};}}
      log.push({rawcall:fn});return null;
    }catch(e){return {ok:false,error:String(e.message)};}});
  await page.addInitScript(()=>{
    localStorage.setItem('eexam_session_token','TESTTOKEN');
    const mk=()=>{let ok=null,bad=null;const t={};let px;
      t.withSuccessHandler=f=>{ok=f;return px};t.withFailureHandler=f=>{bad=f;return px};
      px=new Proxy(t,{get(t,p){if(p in t)return t[p];return (...a)=>{window.__srv(p,a).then(r=>ok&&ok(r)).catch(e=>bad&&bad(e));};}});return px;};
    window.google={script:{run:new Proxy({}, {get(_,p){return mk()[p];}})}};
  });
  page.on('pageerror',e=>log.push({pageerror:String(e.message).slice(0,200)}));
  page.on('dialog',d=>{log.push({dialog:d.message().slice(0,200)});d.dismiss();});
  await page.goto('http://eexam.test/');await page.waitForTimeout(2500);
  await page.screenshot({path:OUT+`/step1_${scenario}.png`});
  await page.locator('button.edit-btn').first().click();await page.waitForTimeout(2000);
  await page.screenshot({path:OUT+`/step2_${scenario}.png`});
  const btns=await page.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>b.offsetParent).map(b=>b.innerText.trim().replace(/\s+/g,' ')).filter(Boolean));
  await page.getByRole('button',{name:'บันทึก',exact:true}).click();await page.waitForTimeout(2500);
  await page.screenshot({path:OUT+`/step3_${scenario}.png`});
  const toast=await page.evaluate(()=>[...document.querySelectorAll('[role=alert],[role=status],.toast,#toast,.msg,.error')].map(e=>e.innerText.trim()).filter(Boolean));
  console.log('TOAST',JSON.stringify(toast));
  fs.writeFileSync(OUT+`/log_${scenario}.json`,JSON.stringify(log,null,1));
  console.log(scenario,JSON.stringify(log).slice(0,1500));
  const txt=await page.evaluate(()=>document.body.innerText.slice(0,600));console.log(txt);
  await browser.close();
})();
