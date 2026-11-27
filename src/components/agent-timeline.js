import {describeMessage, conversationKey} from "./agent-message.js";
const category = kind => kind==="AGENT_DECISION_UNAVAILABLE"?"Backup control":kind==="INTERVENTION"?"Building change":kind==="LOCAL_DECISION"?"Room decision":kind==="COMMITTED_ACTION"?"Equipment action":kind==="PHYSICAL_OUTCOME"?"Next observation":kind.startsWith("MESSAGE")?"Communication":kind.includes("NEGOTIATION")?"Negotiation":kind.includes("AREA")?"Coordination":/FDD|G2|G5/.test(kind)?"Diagnostic event":"Observation";
export function timelineMarkup(evidence,esc) {
  return `<ol>${evidence.map(item=>{
    const message=item.kind?.startsWith("MESSAGE"), payload=item.evidence||{};
    const summary=message?describeMessage({command:payload.command,payload:payload.payload}):item.summary||item.kind;
    return `<li><span class="timeline-step">${item.simulationStep==null?"Comparison":"Step "+esc(item.simulationStep)}</span><div><span class="event-category">${esc(category(item.kind||""))}</span><b>${esc(summary)}</b>${message?`<small>${esc(item.summary||"Recorded message")}</small>`:""}<details><summary>Source &amp; linked evidence</summary><p>${esc(item.kind)} · ${esc(item.sourceId||"No source ID")}</p><p>Linked parents: ${esc((item.parentEventIds||[]).join(", ")||"None recorded")}</p><pre>${esc(JSON.stringify(payload,null,2))}</pre></details></div></li>`;
  }).join("")}</ol>`;
}
export function negotiationsMarkup(rows,esc) {
  if(!rows.length)return '<p class="empty-state">No negotiation is recorded yet. Try competing room demands under limited power, then advance the simulation.</p>';
  const groups=new Map();
  for(const row of rows){const id=conversationKey(row);if(!groups.has(id))groups.set(id,[]);groups.get(id).push(row);}
  return [...groups].map(([id,items])=>`<article class="conversation"><h4>Conversation · ${esc(id)}</h4><ol>${items.map(row=>`<li><div><span class="status-pill">${esc(row.delivery?.join(" · ")||row.status)}</span> <small>Step ${esc(row.step)} · ${esc(row.type)}</small></div><p>${esc(row.summary)}</p></li>`).join("")}</ol><p class="subtle">Check the committed equipment action for this step to verify physical execution.</p></article>`).join("");
}
