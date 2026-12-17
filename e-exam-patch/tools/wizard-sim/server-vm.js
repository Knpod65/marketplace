// Real Apps Script server code (App.gs/Config.gs) in a Node vm with stubbed services
const fs=require('fs'),vm=require('vm');
const GAS=process.env.EEXAM_GAS_DIR||'gas';
const tz='Asia/Bangkok';
const ctx={console,Date,Math,JSON,Object,Array,String,Number,RegExp,Error,parseInt,parseFloat,isNaN,
 Session:{getScriptTimeZone:()=>tz,getActiveUser:()=>({getEmail:()=> ''})},
 Utilities:{formatDate:(d,z,f)=>{const o=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:z||tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).formatToParts(d).filter(p=>p.type!='literal').map(p=>[p.type,p.value]));return f.replace('yyyy',o.year).replace('MM',o.month).replace('dd',o.day).replace('HH',o.hour).replace('mm',o.minute).replace('ss',o.second)}},
 PropertiesService:{getScriptProperties:()=>({getProperty:()=>null,getProperties:()=>({})})},
 CacheService:{getScriptCache:()=>({get:()=>null,put(){},remove(){}})},
 SpreadsheetApp:{},LockService:{},HtmlService:{},DriveApp:{},MailApp:{},ScriptApp:{}};
vm.createContext(ctx);
for(const f of ['Config.gs','App.gs']){
  try{vm.runInContext(fs.readFileSync(GAS+'/'+f,'utf8'),ctx,{filename:f});}catch(e){console.error('load',f,e.message);}
}
module.exports=ctx;
if(require.main===module){console.log(typeof ctx.sanitizeExamPayload_,typeof ctx.wizardViewOfResponse_,typeof ctx.lockScheduleForFileRound_,typeof ctx.normalizeDateOnly_,typeof ctx.isCentralMode_);}
