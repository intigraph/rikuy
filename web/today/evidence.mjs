// A modal keeps the selected read in the DOM while live panels refresh behind it.
export function element(tag,text,cls){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}

export function inspectButton(key,text,label,open){
  const button=element('button',text,'inspect');
  button.type='button';
  button.dataset.inspect=key;
  button.setAttribute('aria-label',text&&!label.includes(text)?text+' · Inspect '+label:'Inspect '+label);
  button.setAttribute('aria-haspopup','dialog');
  button.addEventListener('click',()=>open(button));
  return button;
}

export function detailsDialog(trigger,title,backLabel='Back to brief'){
  const dialog=element('dialog',undefined,'evidence');
  dialog.setAttribute('aria-label',title);
  const back=element('button','← '+backLabel,'inspect');
  back.type='button';
  back.addEventListener('click',()=>dialog.close());
  dialog.append(back,element('h2',title));
  const parent=trigger.closest('dialog'),panel=trigger.closest('[role=tabpanel]')||document;
  const scroller=parent||document.scrollingElement,top=scroller.scrollTop;
  dialog.addEventListener('close',()=>{
    dialog.remove();
    const replacement=[...panel.querySelectorAll('[data-inspect]')].find(n=>n.dataset.inspect===trigger.dataset.inspect);
    const target=trigger.isConnected?trigger:replacement||document.getElementById(panel.getAttribute?.('aria-labelledby'));
    target?.focus({preventScroll:true});
    scroller.scrollTop=top;
  },{once:true});
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
