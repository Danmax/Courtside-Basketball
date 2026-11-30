import { node } from './ui.js';
import { EVENT_PADS, eventPad } from './event-pads.js';
export function mountPlaylistEditor(parent,{getBoard,change,start,stop}){
 const panel=node('section','',parent,'soundboard-setup');node('h2','Playlist',panel);
 node('p','Queue up to 32 pad sounds, including saved recordings. Plays once in order. Send pads to OBS also sends the playlist.',panel,'soundboard-help');
 const label=node('label','Playlist sound',panel),select=node('select','',label);select.setAttribute('aria-label','Playlist sound');for(const pad of EVENT_PADS)node('option',pad.label,select).value=pad.id;
 const status=node('p','',panel,'soundboard-help');status.setAttribute('role','status');const list=node('ol','',panel);let busy=false;
 const action=(parent,text,fn)=>{const button=node('button',text,parent);button.type='button';button.onclick=async()=>{if(busy)return;busy=true;try{await fn();}catch(e){status.textContent=e.message;}finally{busy=false;render();}};return button;};
 const edit=async fn=>{if(!await change(board=>({...board,playlist:fn([...(board.playlist||[])])})))throw new Error('Wait for the pending save.');};
 action(panel,'Add to playlist',()=>edit(items=>[...items,select.value]));action(panel,'Play playlist',start);action(panel,'Stop playlist',stop);
 function render(){list.replaceChildren();const board=getBoard();for(const [index,id] of (board.playlist||[]).entries()){const row=node('li','',list);node('span',board.samples?.[id]?.name||eventPad(id).label,row);action(row,'Move up '+(index+1),()=>edit(items=>{if(index)[items[index-1],items[index]]=[items[index],items[index-1]];return items;}));action(row,'Move down '+(index+1),()=>edit(items=>{if(index<items.length-1)[items[index+1],items[index]]=[items[index],items[index+1]];return items;}));action(row,'Remove '+(index+1),()=>edit(items=>items.filter((_,i)=>i!==index)));} }
 return {render};
}
