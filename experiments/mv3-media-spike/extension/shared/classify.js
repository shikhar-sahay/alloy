// Capability classes from ALLOY-M1-01 section 5. Class 4 is reported per tab or frame, not per element.

/** @typedef {'controllable'|'partial'|'unsupported'|'undiscoverable'} MediaClass */
/** @typedef {{hasSource:boolean,errorCode:number|null,readyState:number,duration:number|null,seekableEnd:number}} MediaFacts */

/** @param {MediaFacts} f @returns {{class:MediaClass,actions:string[],why:string|null}} */
export function classify(f) {
  if (f.errorCode !== null) {
    return { class: 'unsupported', actions: [], why: `media error code ${f.errorCode}` };
  }
  if (!f.hasSource) return { class: 'unsupported', actions: [], why: 'no source' };
  const basic = ['play', 'pause', 'volume', 'rate'];
  if (f.readyState === 0) return { class: 'partial', actions: basic, why: 'metadata not loaded' };
  // A null duration stands for Infinity (live) or NaN, neither of which survives JSON.
  if (f.duration === null) return { class: 'partial', actions: basic, why: 'no finite duration' };
  if (f.seekableEnd <= 0) return { class: 'partial', actions: basic, why: 'not seekable' };
  return { class: 'controllable', actions: [...basic, 'seek'], why: null };
}

/**
 * Explains a tab whose audio cannot be traced to a discovered playing element.
 * @param {{audible:boolean,playing:number,framesSeen:number,framesTotal:number|null}} t
 * @returns {{class:MediaClass,why:string}|null}
 */
export function explainTab(t) {
  if (t.framesTotal !== null && t.framesSeen < t.framesTotal) {
    return { class: 'undiscoverable', why: `${t.framesTotal - t.framesSeen} frame(s) not accessible` };
  }
  if (t.audible && t.playing === 0) {
    return { class: 'unsupported', why: 'tab is audible but no accessible element is playing' };
  }
  return null;
}
