import {renderSpend} from '/today/spend/view.mjs';
const response=await fetch('/demo-spend.json');
const views=await response.json();
for(const {item,view} of views){
 const section=document.createElement('section'),title=document.createElement('h2'),body=document.createElement('div');
 title.textContent=item;section.append(title,body);document.querySelector('main').append(section);renderSpend(body,view);
}
