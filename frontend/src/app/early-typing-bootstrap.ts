import { EARLY_TYPING_REQUIRED_CONFIG } from "./early-typing-config";

type EarlyTypingEvent =
  | {
      op: "insert";
      data: string;
      now: number;
      date: number;
    }
  | {
      op: "delete";
      kind: "deleteContentBackward" | "deleteWordBackward";
      now: number;
      date: number;
    }
  | {
      op: "key";
      kind: "keydown" | "keyup";
      code: string;
      ctrl?: true;
      shift?: true;
      alt?: true;
      meta?: true;
      now: number;
    };

export type EarlyTypingBridge = {
  events: EarlyTypingEvent[];
  words: string[];
  tapped: boolean;
  dispose: () => void;
};

export type EarlyTypingWindow = Window & {
  __caretEarlyTyping?: EarlyTypingBridge;
};

const incompatibleConfigCheck = [
  "(Array.isArray(c.funbox)&&c.funbox.length>0)",
  ...Object.entries(EARLY_TYPING_REQUIRED_CONFIG).map(([key, expected]) =>
    typeof expected === "boolean"
      ? `c.${key}===${String(!expected)}`
      : `(c.${key}&&c.${key}!==${JSON.stringify(expected)})`,
  ),
].join("||");

/**
 * Trusted head script that captures typing against the SSR preview before
 * JavaScript/Wasm hydrate, giving immediate visual feedback and handing off
 * timestamped keystrokes and key-timing observations to the real engine.
 */
export const earlyTypingBootstrap = `(()=>{if(location.pathname!=="/")return;const sp=new URLSearchParams(location.search);if(sp.has("testSettings")||sp.has("challenge"))return;let disposed=false,checked=false,compatible=false,started=false,ended=false,smooth=true,startedAt=0,previewMode="",previewTime=0,previewWords=0,wordIdx=0,cur="",scrollY=0,root=null,wordsEl=null,caretEl=null,wordEls=[],words=[],inputs=[];const events=[];const loggedCodes=new Set();const rtlRe=/[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF]/;const bridge={events,words,tapped:false,dispose};window.__caretEarlyTyping=bridge;function dispose(){if(disposed)return;disposed=true;loggedCodes.clear();document.removeEventListener("keydown",onKey,true);document.removeEventListener("keyup",onKeyUp,true);document.removeEventListener("pointerdown",onPointer,true);}function init(){if(checked)return compatible;checked=true;root=document.querySelector("[data-initial-typing]");wordsEl=root&&root.querySelector("[data-initial-words]");if(!root||!wordsEl||root.closest("[inert]")){dispose();return false;}wordEls=Array.from(wordsEl.querySelectorAll(".word"));if(wordEls.length===0){dispose();return false;}let preview=null;try{preview=JSON.parse(root.getAttribute("data-initial-preview")||"null");}catch{}if(!preview||(preview.mode!=="time"&&preview.mode!=="words")){dispose();return false;}previewMode=preview.mode;previewTime=typeof preview.time==="number"?preview.time:0;previewWords=typeof preview.words==="number"?preview.words:0;try{const c=JSON.parse(localStorage.getItem("config")||"null");if(c&&typeof c==="object"){if(c.smoothCaret==="off")smooth=false;if(c.mode!==undefined&&c.mode!==preview.mode){dispose();return false;}if(preview.mode==="time"&&c.time!==undefined&&c.time!==preview.time){dispose();return false;}if(preview.mode==="words"&&c.words!==undefined&&c.words!==preview.words){dispose();return false;}if(c.language!==undefined&&c.language!==preview.language){dispose();return false;}if(c.punctuation!==undefined&&c.punctuation!==preview.punctuation){dispose();return false;}if(c.numbers!==undefined&&c.numbers!==preview.numbers){dispose();return false;}if(${incompatibleConfigCheck}){dispose();return false;}}}catch{}for(let i=0;i<wordEls.length;i++){const t=wordEls[i].textContent||"";if(i<5&&rtlRe.test(t)){dispose();return false;}words.push(t);}caretEl=root.querySelector("[data-initial-caret]");compatible=true;return true;}function keyCode(e){return e.code&&e.key!=="Unidentified"?e.code:"NoCode";}function logKey(kind,e,now){if(events.length>=1500)return;const code=keyCode(e);if(kind==="keydown")loggedCodes.add(code);else if(!loggedCodes.delete(code))return;const ev={op:"key",kind,code,now};if(e.ctrlKey)ev.ctrl=true;if(e.shiftKey)ev.shift=true;if(e.altKey)ev.alt=true;if(e.metaKey)ev.meta=true;events.push(ev);}function renderWord(idx,val){const el=wordEls[idx];if(!el)return;const target=Array.from(words[idx]);const typed=Array.from(val);const children=el.children;for(let i=0;i<target.length;i++){const l=children[i];if(!l)break;l.className=i<typed.length?(typed[i]===target[i]?"correct":"incorrect"):"";}for(let i=target.length;i<typed.length;i++){let l=children[i];if(!l){l=document.createElement("letter");el.appendChild(l);}l.className="incorrect extra";l.textContent=typed[i];}while(el.children.length>Math.max(target.length,typed.length))el.lastElementChild.remove();}function moveCaret(){if(!caretEl||!wordsEl)return;const el=wordEls[wordIdx];if(!el)return;const firstTop=wordEls[0].offsetTop;let lineStep=0;for(let i=1;i<wordEls.length;i++){if(wordEls[i].offsetTop>firstTop){lineStep=wordEls[i].offsetTop-firstTop;break;}}if(lineStep>0){if(el.offsetTop-scrollY>firstTop+lineStep*1.5){scrollY=el.offsetTop-(firstTop+lineStep);wordsEl.style.transform="translateY(-"+scrollY+"px)";}else if(el.offsetTop<scrollY+firstTop){scrollY=Math.max(0,el.offsetTop-firstTop);wordsEl.style.transform=scrollY?"translateY(-"+scrollY+"px)":"";}}const letters=el.children;const len=Array.from(cur).length;let left=el.offsetLeft,top=el.offsetTop,lh=el.offsetHeight;if(letters.length>0){if(len<letters.length){const l=letters[len];left=el.offsetLeft+l.offsetLeft;top=el.offsetTop+l.offsetTop;lh=l.offsetHeight;}else{const l=letters[letters.length-1];left=el.offsetLeft+l.offsetLeft+l.offsetWidth;top=el.offsetTop+l.offsetTop;lh=l.offsetHeight;}}caretEl.style.left=(left-caretEl.offsetWidth/2)+"px";caretEl.style.top=(top+(lh-caretEl.offsetHeight)/2-scrollY)+"px";if(!caretEl.dataset.moved){caretEl.dataset.moved="1";if(smooth&&(!window.matchMedia||!window.matchMedia("(prefers-reduced-motion: reduce)").matches))caretEl.style.transition="left 80ms ease, top 80ms ease";}}function markStarted(now){if(started)return;started=true;startedAt=now;const cfg=root&&root.querySelector('[data-ui-element="initialTestConfig"]');if(cfg)cfg.style.opacity="0";}function pastTimeLimit(now){if(previewMode==="time"&&previewTime>0&&startedAt>0&&now-startedAt>=previewTime*1000){ended=true;return true;}return false;}function onPointer(e){if(disposed)return;if(location.pathname!=="/"||(root&&!root.isConnected)){dispose();return;}const t=e.target;if(t instanceof Element&&t.closest("[data-initial-words]"))bridge.tapped=true;}function onKeyUp(e){if(disposed)return;if(location.pathname!=="/"||(root&&!root.isConnected)){dispose();return;}if(loggedCodes.size===0)return;logKey("keyup",e,performance.now());}function onKey(e){if(disposed)return;if(location.pathname!=="/"||(root&&!root.isConnected)){dispose();return;}if(ended||e.defaultPrevented||e.isComposing||e.keyCode===229||e.metaKey)return;const ae=document.activeElement;if(ae&&((ae.tagName==="INPUT"||ae.tagName==="TEXTAREA"||ae.tagName==="SELECT"||ae.tagName==="A"||ae.tagName==="BUTTON")||ae.isContentEditable))return;const now=performance.now();if(pastTimeLimit(now))return;const isModifier=e.key==="Shift"||e.key==="Control"||e.key==="Alt"||e.key==="AltGraph";const isBackspace=e.key==="Backspace";const isChar=e.key.length===1&&((!e.ctrlKey&&!e.altKey)||(e.getModifierState&&e.getModifierState("AltGraph")));if(!isModifier&&!isBackspace&&!isChar)return;if(!init())return;if(!started&&e.key===" "){e.preventDefault();return;}if(isModifier){if(!e.repeat)logKey("keydown",e,now);return;}if(isBackspace){if(wordIdx===0&&cur.length===0)return;e.preventDefault();if(events.length>=1500)return;const wordDel=e.ctrlKey||e.altKey;if(cur.length>0){cur=wordDel?"":Array.from(cur).slice(0,-1).join("");}else if(wordIdx>0&&inputs[wordIdx-1]!==words[wordIdx-1]){wordIdx--;cur=wordDel?"":inputs[wordIdx];inputs.length=wordIdx;wordEls[wordIdx].classList.remove("typed","error");}else{return;}if(!e.repeat)logKey("keydown",e,now);events.push({op:"delete",kind:wordDel?"deleteWordBackward":"deleteContentBackward",now,date:Date.now()});renderWord(wordIdx,cur);moveCaret();return;}if(e.key===" "){e.preventDefault();if(cur.length===0||events.length>=1500)return;const isLastPreview=wordIdx+1>=wordEls.length;const isFinalTestWord=isLastPreview&&previewMode==="words"&&wordEls.length===previewWords;if(isLastPreview&&!isFinalTestWord)return;inputs[wordIdx]=cur;wordEls[wordIdx].classList.add("typed");if(cur!==words[wordIdx])wordEls[wordIdx].classList.add("error");if(!e.repeat)logKey("keydown",e,now);events.push({op:"insert",data:" ",now,date:Date.now()});if(isFinalTestWord){ended=true;return;}wordIdx++;cur="";moveCaret();return;}e.preventDefault();if(events.length>=1500||Array.from(cur).length>=Array.from(words[wordIdx]).length+20)return;cur+=e.key;if(!e.repeat)logKey("keydown",e,now);events.push({op:"insert",data:e.key,now,date:Date.now()});markStarted(now);renderWord(wordIdx,cur);moveCaret();if(previewMode==="words"&&wordEls.length===previewWords&&wordIdx+1===wordEls.length&&cur===words[wordIdx])ended=true;}document.addEventListener("keydown",onKey,true);document.addEventListener("keyup",onKeyUp,true);document.addEventListener("pointerdown",onPointer,true);})();`;
