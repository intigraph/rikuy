const panel=document.querySelector('#install-brief');
const button=panel.querySelector('button');
const status=panel.querySelector('[role=status]');
const standalone=matchMedia('(display-mode: standalone)');
let prompt;
function refresh(){panel.hidden=standalone.matches||navigator.standalone===true;}
refresh();
standalone.addEventListener('change',refresh);
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  prompt=event;
  button.hidden=false;
});
button.addEventListener('click',async()=>{
  if(!prompt)return;
  const current=prompt;
  prompt=null;
  button.hidden=true;
  try{
    await current.prompt();
    const choice=await current.userChoice;
    status.textContent=choice.outcome==='accepted'?'Installation requested.':'Install later from the browser menu.';
  }catch{status.textContent='Use the browser menu to add Brief to your home screen.';}
});
window.addEventListener('appinstalled',()=>{panel.hidden=true;});
const link=document.querySelector('#app-settings');
const notifications=document.querySelector('#notification-settings');
function updateLink(){
  link.hidden=panel.hidden&&notifications.hidden;
  link.textContent=panel.hidden?'Alerts':'Install';
  link.href=panel.hidden?'#notification-settings':'#install-brief';
}
new MutationObserver(updateLink).observe(notifications,{attributes:true,attributeFilter:['hidden']});
new MutationObserver(updateLink).observe(panel,{attributes:true,attributeFilter:['hidden']});
updateLink();
link.addEventListener('click',event=>{
  event.preventDefault();
  const target=panel.hidden?notifications:panel;
  target.open=true;
  target.querySelector('summary').focus();
  target.scrollIntoView({block:'center'});
});
