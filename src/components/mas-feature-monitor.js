const definitions = {
  communication:["Communication","Agents exchange and process information."],
  coordination:["Coordination","Agents organize actions around the shared electricity limit."],
  negotiation:["Negotiation","Agents evaluate resource offers and concessions. An observed exchange is not necessarily a successful agreement."],
  butterfly_effect:["Butterfly effect","A local change may affect other rooms. Matched trials are needed to assess downstream amplification."],
  emergent_behaviour:["Emergent behaviour","Collective patterns need interaction traces and comparisons over time."],
};
const statuses = {NOT_OBSERVED:"Not observed yet",IN_PROGRESS:"In progress",OBSERVED:"Observed",CANDIDATE:"Possible effect",UNDER_EVALUATION:"Collecting evidence",SUPPORTED_BY_EVIDENCE:"Supported by evidence",NOT_SUPPORTED:"Not supported in this trial"};
export function featureMonitorMarkup(features, escapeHtml, selected=null) {
  return Object.entries(definitions).map(([key,[name,description]])=>{
    const item=(features||[]).find(f=>f.feature===key), status=item?.status||"NOT_OBSERVED";
    return `<button type="button" class="feature-card ${selected===key?"selected":""}" data-feature="${key}" aria-pressed="${selected===key}"><b>${name}</b><span title="${escapeHtml(status)}" class="status-pill status-${escapeHtml(status.toLowerCase())}">${escapeHtml(statuses[status]||status)}</span><small>${escapeHtml(description)}</small></button>`;
  }).join("");
}
