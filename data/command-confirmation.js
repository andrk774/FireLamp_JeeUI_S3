'use strict';
globalThis.LampControlValue = function(control, value) {
  return !!control && Number.isInteger(control.min) && Number.isInteger(control.max)
    && control.min <= control.max && Number.isInteger(value)
    && value >= control.min && value <= control.max;
};
globalThis.LampConfirmation = function(query, state) {
  const params = new URLSearchParams(query), mismatches = [];
  for (const [key, field] of [['effect','effect'],['brtpct','brtpct'],['bright','bright']]) {
    if (params.has(key)) {
      const requested = Number(params.get(key));
      if (!Number.isFinite(requested) || !Number.isFinite(state[field]) || Math.abs(state[field]-requested) > (key==='brtpct'?1:0)) mismatches.push(key);
    }
  }
  if (params.has('on') && !state.pwr) mismatches.push('on');
  if (params.has('off') && !!state.pwr) mismatches.push('off');
  return mismatches;
};
