// Presentation helpers use recorded state only. They never choose equipment actions.
export const stageLabels = {OFF:"Standby", FAN:"FAN · Air circulation", COOL1:"Cooling · low", COOL2:"Cooling · high", HEAT1:"Heating · low", HEAT2:"Heating · high"};
export const stageName = mode => stageLabels[mode] || mode || "Not recorded";
export const words = value => String(value ?? "Not recorded").replaceAll("_", " ").toLowerCase();
export function latestAction(actions, unitId) {
  return actions.filter(a => a.snapshot?.units?.[unitId]).reduce((latest, a) => !latest || Number(a.simulationStep) > Number(latest.simulationStep) ? a : latest, null);
}
export function roomComfort(zone) {
  const t = Number(zone.temperature_f), low = Number(zone.effective_heat_setpoint_f), high = Number(zone.effective_cool_setpoint_f);
  if (![t,low,high].every(Number.isFinite)) return {label:"Reading unavailable", kind:"unknown"};
  return t > high ? {label:"Too warm",kind:"warm"} : t < low ? {label:"Too cool",kind:"cool"} : {label:"Within target",kind:"comfortable"};
}
export function buildingMarkup(model, state, actions, selected, esc) {
  const groups = Object.values(model.areas).map(area => ({...area, unitIds:model.unitIds.filter(uid=>model.unitDetails[uid]?.zone?.area_id===area.area_id)}));
  const grouped = new Set(groups.flatMap(g=>g.unitIds));
  const other = model.unitIds.filter(uid=>!grouped.has(uid));
  if (other.length) groups.push({name:"Other rooms",area_id:"other",unitIds:other});
  return groups.map(area => `<section class="area-group"><div class="area-heading"><h3>${esc(area.name)}</h3><span>${area.unitIds.reduce((sum,uid)=>sum+Number(state.zones[state.units[uid]?.zone_id]?.occupancy||0),0)} people</span></div><div class="area-rooms">${area.unitIds.map(uid=>{
    const unit=state.units[uid]; if(!unit)return "";
    const zone=state.zones[unit.zone_id]; if(!zone)return "";
    const comfort=roomComfort(zone), action=latestAction(actions,uid), decision=action?.decisions?.[uid];
    return `<button type="button" class="room-card ${selected===uid?"selected":""} ${zone.over_design_occupancy?"overload":""}" data-room="${esc(uid)}" aria-pressed="${selected===uid}">
      <span class="room-top"><b>Zone ${esc(unit.zone_id)}</b><span class="comfort ${comfort.kind}">${esc(comfort.label)}</span></span>
      <strong>${Number(zone.temperature_f).toFixed(1)}<small>°F</small></strong><span>${Number(zone.occupancy)} / ${Number(zone.design_occupancy)} people${zone.over_design_occupancy?" · above plan":""}</span>
      <span class="room-mode">${esc(stageName(unit.actual_mode))} <small>${Number(unit.reading?.power||0).toFixed(2)} kW</small></span>
      <span class="room-request">${action?.outcome==="fallback"?"Backup request":"Requested"}: ${esc(stageName(unit.requested_mode))}<br>Approved: ${esc(stageName(unit.approved_mode))}</span>
      <small>Target now ${Number(zone.effective_heat_setpoint_f).toFixed(0)}–${Number(zone.effective_cool_setpoint_f).toFixed(0)}°F · ${esc(words(unit.equipment_condition))}</small>
      <span class="room-reason">${esc(decision?.reason || "Advance a step to see this agent’s decision.")}</span><small class="equipment-id">${esc(uid)}</small></button>`;
  }).join("")}</div></section>`).join("");
}
export function decisionMarkup(action, uid, name, esc) {
  if(!action)return '<p class="eyebrow">FOLLOW A DECISION</p><h2>Ready to see the agents work?</h2><p>Advance one five-minute step. Each room agent will evaluate its needs, request an equipment setting, and share the available power.</p>';
  const d=action.decisions?.[uid]||{}, zone=action.snapshot?.zones?.[action.snapshot?.units?.[uid]?.zone_id];
  return `${action.outcome==="fallback"?'<p class="error-text">Backup controller used for this interval. Requests below are backup defaults, not successful agent decisions.</p>':""}<p class="eyebrow">FOLLOW A DECISION · STEP ${esc(action.simulationStep)}</p><h2>Why did ${esc(name)} act?</h2>
    <div class="decision-flow"><div><span>Room observed</span><b>${d.observed_f==null?"Not recorded":Number(d.observed_f).toFixed(1)+"°F"}</b></div><div><span>Agent requested</span><b>${esc(stageName(action.requested?.[uid]))}</b></div><div><span>Equipment applied</span><b>${esc(stageName(action.modes?.[uid]))}</b></div><div><span>Building electricity</span><b>${Number(action.power_kw).toFixed(2)} / ${Number(action.limit_kw).toFixed(2)} kW</b></div></div>
    <p>${esc(d.reason || "No explanation was recorded for this action.")}</p>
    ${zone?`<p class="subtle">After this interval: ${Number(zone.temperature_f).toFixed(1)}°F · ${Number(zone.occupancy)} people · ${esc(roomComfort(zone).label)}. Compare the history below to assess recovery.</p>`:""}
    <details><summary>Decision details</summary><p>Controller: ${esc(action.controller||"Not recorded")} · Outcome: ${esc(action.outcome||"Not recorded")}</p><p>${esc((d.reason_codes||[]).map(words).join(" · ")||"No additional decision signals recorded.")}</p>${d.alternatives?.length?`<ul>${d.alternatives.map(a=>`<li>${esc(stageName(a.mode))}: ${Number(a.powerKw).toFixed(2)} kW; predicted ${Number(a.predictedTemperatureF).toFixed(1)}°F</li>`).join("")}</ul>`:""}</details>`;
}
export const situationGuides = [
  {title:"People arrive",scenario:"morning_arrival",feature:"Communication",description:"Watch occupancy and comfort targets change, then follow the agents’ requests and recorded messages."},
  {title:"Share limited power",scenario:"demand_response",feature:"Coordination",description:"A scheduled electricity reduction creates a shared constraint. Compare requested and applied equipment settings."},
  {title:"Competing rooms",scenario:"competing_zones",feature:"Negotiation",description:"Occupied rooms compete for power. Inspect offers and outcomes; a successful agreement is not guaranteed."},
  {title:"One unexpected arrival",scenario:"unexpected_office_arrival",feature:"Butterfly candidate",description:"One person enters an empty office after 60 simulated minutes. Downstream effects need matched comparisons; an arrival alone proves no cascade."},
  {title:"Collective behaviour",scenario:"sustained_demand",feature:"Emergence candidate",description:"Follow changing demand over many intervals. Use Compare strategies to examine collective patterns with and without negotiation."},
];
