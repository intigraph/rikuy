// Presentation only. Calendar buckets, protocol timestamps and signatures stay unchanged.
const formatter=new Intl.DateTimeFormat('en-US',{
  month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit',
  hourCycle:'h23',timeZoneName:'short'
});
export function localTime(value,{clockOnly=false}={}){
  if(value==null||value==='')return 'UNKNOWN';
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return 'UNKNOWN';
  const p=Object.fromEntries(formatter.formatToParts(date).map(({type,value})=>[type,value]));
  const clock=p.hour+':'+p.minute+' '+p.timeZoneName;
  if(clockOnly)return clock;
  const year=date.getFullYear()===new Date(Date.now()).getFullYear()?'':' '+p.year;
  return p.month+' '+p.day+year+', '+clock;
}
