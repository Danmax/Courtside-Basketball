import { EVENT_PADS } from './event-pads.js';
const duration = (board, id) => board.samples?.[id]?.durationMs ?? EVENT_PADS.find(pad=>pad.id===id)?.durationMs;
export function validatePlaylist(value = []) {
  if (!Array.isArray(value) || value.length > 32 || value.some(id => !EVENT_PADS.some(pad => pad.id === id))) throw new Error('A playlist can contain up to 32 valid pad sounds.');
  return [...value];
}
export function validateSequence(value, board) {
  if (value == null) return null;
  if (typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value.id) || !Number.isSafeInteger(value.startedAt) || value.startedAt < 0 || !Array.isArray(value.entries) || !value.entries.length || value.entries.length > 32) throw new Error('Invalid sound playlist playback.');
  const entries = value.entries.map(entry => { if (!entry || !Number.isSafeInteger(entry.durationMs) || entry.durationMs <= 0 || duration(board, entry.padId) !== entry.durationMs) throw new Error('Playlist sound changed. Stop the playlist before editing its samples.'); return {padId:entry.padId,durationMs:entry.durationMs}; });
  if (!Number.isSafeInteger(value.startedAt + entries.reduce((sum,item)=>sum+item.durationMs,0))) throw new Error('Invalid playlist time.');
  return {id:value.id,startedAt:value.startedAt,entries};
}
export function startSequence(board, now, id = crypto.randomUUID()) {
  const playlist=validatePlaylist(board.playlist); if(!playlist.length) throw new Error('Add sounds to the playlist first.');
  return validateSequence({id,startedAt:now,entries:playlist.map(padId=>({padId,durationMs:duration(board,padId)}))},board);
}
export function sequenceCue(board, now) {
  const sequence=board.sequence;if(!sequence)return null;let start=sequence.startedAt;
  for(let index=0;index<sequence.entries.length;index++){const entry=sequence.entries[index],end=start+entry.durationMs;if(now>=start&&now<end)return {id:sequence.id+'-'+index,padId:entry.padId,startedAt:start,endsAt:end,...(board.samples?.[entry.padId]?{sample:board.samples[entry.padId]}:{})};start=end;}
  return null;
}
