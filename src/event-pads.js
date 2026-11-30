export const EVENT_PADS = [
  { id: 'score', label: 'Score', icon: '🏀', key: '1', color: '#ff9855', durationMs: 1500, motif: 'rise' },
  { id: 'three', label: '3 Pointer', icon: '🎯', key: '2', color: '#61d8ed', durationMs: 1800, motif: 'three' },
  { id: 'defense', label: 'Defense', icon: '🛡️', key: '3', color: '#7bafff', durationMs: 2100, motif: 'drums' },
  { id: 'travel', label: 'Traveling', icon: '👟', key: '4', color: '#c59aff', durationMs: 1500, motif: 'whistle' },
  { id: 'dunk', label: 'Slam dunk', icon: '💥', key: 'Q', color: '#ffac66', durationMs: 1700, motif: 'slam' },
  { id: 'block', label: 'Big block', icon: '✋', key: 'W', color: '#ba9bff', durationMs: 1400, motif: 'drop' },
  { id: 'steal', label: 'Steal', icon: '⚡', key: 'E', color: '#f2d66d', durationMs: 1400, motif: 'rise' },
  { id: 'andone', label: 'And one', icon: '🔥', key: 'R', color: '#ff8796', durationMs: 1900, motif: 'three' },
  { id: 'applause', label: 'Applause', icon: '👏', key: 'A', color: '#79dfa8', durationMs: 2100, motif: 'claps' },
  { id: 'horn', label: 'Air horn', icon: '📣', key: 'S', color: '#f4c26c', durationMs: 1500, motif: 'horn' },
  { id: 'buzzer', label: 'Buzzer', icon: '⏱️', key: 'D', color: '#ff8890', durationMs: 1300, motif: 'buzz' },
  { id: 'whistle', label: 'Whistle', icon: '📯', key: 'F', color: '#b8d4e9', durationMs: 1000, motif: 'whistle' },
  { id: 'timeout', label: 'Timeout', icon: '⏸️', key: 'Z', color: '#8caeff', durationMs: 1700, motif: 'down' },
  { id: 'hype', label: 'Get loud', icon: '🙌', key: 'X', color: '#f29dd5', durationMs: 2300, motif: 'drums' },
  { id: 'swish', label: 'Swish', icon: '💨', key: 'C', color: '#73dace', durationMs: 1300, motif: 'swoosh' },
  { id: 'winner', label: 'Winner', icon: '🏆', key: 'V', color: '#efce70', durationMs: 2500, motif: 'fanfare' },
];
export const eventPad = id => EVENT_PADS.find(pad => pad.id === id);
