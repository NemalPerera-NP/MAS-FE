const colors = {OFF:"#c7cbc5",FAN:"#4d9b83",COOL1:"#83bcae",COOL2:"#176e60",HEAT1:"#e5ad6b",HEAT2:"#bf6540"};
function points(values, min, max, width=600, height=110) {
  const range=Math.max(max-min,0.1);
  return values.map((v,i)=>`${i/Math.max(values.length-1,1)*width},${height-(v-min)/range*height}`).join(" ");
}
function timeLabel(seconds) { const minutes=Math.floor(Number(seconds||0)/60); return `${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,"0")}`; }

export function temperatureHistoryMarkup(actions, unitId, interventions=[], escapeHtml=value=>String(value), building={}, events=[]) {
  const records=[...actions].sort((a,b)=>a.simulationStep-b.simulationStep).filter(a=>a.snapshot?.units?.[unitId]);
  if(records.length<2)return '<p class="subtle">Advance at least two intervals to show temperature, occupancy, stage and power history.</p>';
  const zoneId=records[0].snapshot.units[unitId].zone_id;
  const startTime=records[0].snapshot.time_s ?? (Number(records[0].simulationStep)+1)*300;
  const endTime=records.at(-1).snapshot.time_s ?? (Number(records.at(-1).simulationStep)+1)*300;
  const zone=records[0].snapshot.zones[zoneId]||{};
  const temp=records.map(a=>Number(a.snapshot.zones[zoneId]?.temperature_f));
  const cool=records.map(a=>Number(a.snapshot.zones[zoneId]?.effective_cool_setpoint_f ?? a.snapshot.units[unitId].reading?.coolSetpoint ?? temp[0]));
  const heat=records.map(a=>Number(a.snapshot.zones[zoneId]?.effective_heat_setpoint_f ?? a.snapshot.units[unitId].reading?.heatSetpoint ?? temp[0]));
  const occupancy=records.map(a=>Number(a.interval_zone_context?.[zoneId]?.occupancy ?? a.snapshot.zones[zoneId]?.occupancy ?? 0));
  const design=Number(zone.design_occupancy||0);
  const stage=records.map(a=>a.modes?.[unitId]||"OFF");
  const demand=records.map(a=>Number(a.power_kw||0)), caps=records.map(a=>Number(a.limit_kw||0));
  const equipment=new Map((building.equipment||[]).map(u=>[u.unit_id,u]));
  const requested=records.map(action=>Object.entries(action.requested||{}).reduce((sum,[uid,mode])=>{
    const stage=equipment.get(uid)?.stages?.find(item=>item.name===mode);
    return sum+Number(stage?.electrical_power_kw||0);
  },0));
  const min=Math.min(...temp,...cool,...heat)-1,max=Math.max(...temp,...cool,...heat)+1;
  const pmax=Math.max(1,...demand,...caps,...requested);
  const targetsRoom = item => item.target==="building" || item.target===unitId || item.target===zoneId || Array.isArray(item.target)&&item.target.includes(zoneId);
  const applied=new Set(interventions.filter(x=>x.status==="APPLIED" && targetsRoom(x)).map(x=>Number(x.appliedStep)));
  const markers=records.map((a,i)=>applied.has(Number(a.simulationStep))?`<circle cx="${i/Math.max(records.length-1,1)*600}" cy="${110-(temp[i]-min)/(max-min)*110}" r="3" fill="#bd613d"><title>Intervention applied at step ${escapeHtml(a.simulationStep)}</title></circle>`:"").join("");
  const diagnosticEvents=events.filter(event=>{
    const kind=String(event.kind||"");
    const terms=event.terms||{}, participants=[event.unitId,terms.requester,terms.donor,...(terms.donors||[]).map(d=>d.unit_id)];
    return kind.includes("NEGOTIATION")?participants.includes(unitId):/FDD|G2|G5/.test(kind)&&(event.unitId===unitId||event.zoneId===zoneId);
  });
  const eventMarkers=diagnosticEvents.map(event=>{const index=records.findIndex(action=>Number(action.simulationStep)===Number(event.simulationStep));if(index<0)return "";const x=index/Math.max(records.length-1,1)*600;const kind=String(event.kind||"EVENT");const color=kind.includes("FDD")||kind.includes("G2")||kind.includes("G5")?"#bf6540":"#755b9a";return `<path d="M ${x-4} 17 L ${x+4} 17 L ${x} 24 z" fill="${color}"><title>${escapeHtml(kind)} ${escapeHtml(event.status||"recorded")} at step ${escapeHtml(event.simulationStep)}</title></path>`}).join("");
  const timeTicks = (y=90) => records.filter((_,i)=>i===0||i===Math.floor(records.length/2)||i===records.length-1).map(a=>{const i=records.indexOf(a);const x=i/Math.max(records.length-1,1)*600;return `<text x="${Math.min(540,x)}" y="${y}">${escapeHtml(timeLabel(a.snapshot.time_s))}</text>`;}).join("");
  const dataTable = `<details><summary>Read chart values as a table</summary><div class="table-wrap"><table><thead><tr><th>Elapsed time</th><th>Temperature °F</th><th>Target °F</th><th>People</th><th>Stage</th><th>Building kW</th></tr></thead><tbody>${records.map((a,i)=>`<tr><td>${escapeHtml(timeLabel(a.snapshot.time_s))}</td><td>${temp[i].toFixed(2)}</td><td>${heat[i].toFixed(1)}–${cool[i].toFixed(1)}</td><td>${occupancy[i]}</td><td>${escapeHtml(stage[i])}</td><td>${demand[i].toFixed(2)} / ${caps[i].toFixed(2)}</td></tr>`).join("")}</tbody></table></div></details>`;
  return `<div class="chart-stack"><p class="subtle">Elapsed simulation time · Temperature is measured at the end of each interval; occupancy shows people present during that interval.</p>
    <div class="chart-legend"><span class="legend-temp">Room temperature</span><span class="legend-cool">Effective cooling target</span><span class="legend-heat">Effective heating target</span><span class="legend-marker">Applied intervention</span><span class="legend-diagnostic">FDD / G2 / G5</span><span class="legend-negotiation">Negotiation event</span></div>
    <svg class="timeseries" viewBox="0 0 600 140" role="img" aria-label="Temperature and effective comfort targets over simulation time">
      <polyline points="${points(cool,min,max)}" fill="none" stroke="#d18b49" stroke-dasharray="5 4" stroke-width="2"/><polyline points="${points(heat,min,max)}" fill="none" stroke="#9583b4" stroke-dasharray="5 4" stroke-width="2"/><polyline points="${points(temp,min,max)}" fill="none" stroke="#176e60" stroke-width="2"/>${markers}${eventMarkers}
      ${timeTicks(134)}<text x="2" y="12">${max.toFixed(1)}°F</text><text x="2" y="126">${min.toFixed(1)}°F</text></svg>
    <p class="chart-title">Occupancy during interval versus design · ${escapeHtml(zoneId)}</p><svg class="timeseries compact-chart" viewBox="0 0 600 95" role="img" aria-label="Actual occupancy and design occupancy over simulation time"><polyline points="${points(occupancy,0,Math.max(1,design,...occupancy),600,65)}" fill="none" stroke="#527ba1" stroke-width="2"/><polyline points="${points(records.map(()=>design),0,Math.max(1,design,...occupancy),600,65)}" fill="none" stroke="#d18b49" stroke-dasharray="5 4" stroke-width="2"/>${timeTicks()}<text x="4" y="13">${Math.max(design,...occupancy)} people</text></svg>
    <p class="chart-title">Equipment stage by interval</p><div class="stage-strip">${stage.map((mode,i)=>`<i style="background:${colors[mode]||colors.OFF}" title="Step ${escapeHtml(records[i].simulationStep)} (${escapeHtml(timeLabel(records[i].snapshot.time_s ?? (Number(records[i].simulationStep) + 1) * 300))}): ${escapeHtml(mode)}"></i>`).join("")}</div>
    <p class="chart-title">Whole-building requested stage demand and committed building demand</p><div class="chart-legend"><span class="legend-requested">Requested stage power (estimate)</span><span class="legend-temp">Committed electrical demand</span><span class="legend-limit">Building power limit</span></div>
    <svg class="timeseries compact-chart" viewBox="0 0 600 95" role="img" aria-label="Estimated requested stage power, committed demand, and building power limit"><polyline points="${points(requested,0,pmax,600,65)}" fill="none" stroke="#755b9a" stroke-dasharray="2 3" stroke-width="2"/><polyline points="${points(demand,0,pmax,600,65)}" fill="none" stroke="#176e60" stroke-width="2"/><polyline points="${points(caps,0,pmax,600,65)}" fill="none" stroke="#bf6c42" stroke-dasharray="5 4" stroke-width="2"/>${timeTicks()}<text x="4" y="13">${pmax.toFixed(1)} kW</text></svg>${dataTable}
  </div>`;
}

export function comparativeMetricsMarkup(report, escapeHtml=value=>String(value)) {
  const metrics=[["energy_kwh","Energy (kWh)",v=>Number(v).toFixed(2)],["occupant_weighted_discomfort_person_degree_hours","Occupied discomfort (person·°F·h)",v=>Number(v).toFixed(2)],["worst_zone_discomfort_f_degree_hours","Worst-zone discomfort (°F·h)",v=>Number(v).toFixed(2)],["longest_unmet_demand_minutes","Longest unmet demand (min)",v=>Number(v).toFixed(1)],["justified_high_stage_service_fraction","Need-adjusted high-stage service",v=>`${(Number(v)*100).toFixed(1)}%`],["demand_standard_deviation_kw","Demand variability (kW)",v=>Number(v).toFixed(2)],["unoccupied_mechanical_conditioning_hours","Unoccupied conditioning (h)",v=>Number(v).toFixed(2)],["agreements","Negotiation agreements",v=>String(v)]];
  const rows=Object.entries(report.trials||{}).map(([name,trial])=>`<tr><th>${escapeHtml(({fixed:"Fixed priority",mas:"Full MAS",without_negotiation:"MAS without negotiation",fixed_control:"Fixed · unchanged",fixed_perturbed:"Fixed · disturbed",mas_control:"MAS · unchanged",mas_perturbed:"MAS · disturbed",control:"Unchanged observations",sensor_perturbed:"Changed sensor readings"})[name]||name)}</th>${metrics.map(([key,,format])=>`<td>${trial.metrics?.[key]==null?"—":escapeHtml(format(trial.metrics[key]))}</td>`).join("")}</tr>`).join("");
  return `<div class="table-wrap"><table><thead><tr><th>Trial</th>${metrics.map(([,label])=>`<th>${escapeHtml(label)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
export function disturbanceChartMarkup(comparison, escapeHtml=value=>String(value)) {
  const rows=comparison?.trajectory||[]; if(rows.length<2)return "";
  const values=rows.map(r=>Number(r.temperature_rms_f||0)), max=Math.max(0.001,...values), peak=Math.max(0,...values);
  return `<article class="comparison-chart"><h4>Temperature difference across all rooms</h4><svg class="timeseries compact-chart" viewBox="0 0 600 120" role="img" aria-label="RMS temperature difference across matched trial intervals"><polyline points="${points(values,0,max,600,80)}" fill="none" stroke="#755b9a" stroke-width="2"/><text x="0" y="114">Matched steps · peak ${peak.toFixed(3)}°F</text></svg><p>${escapeHtml((comparison.downstream_zones_affected||[]).length)} downstream zones affected · ${comparison.disturbance_kind==="sensor"?"sensor-only comparison; not assessed as butterfly evidence":`butterfly evidence ${escapeHtml(comparison.supports_butterfly_effect?"supported":"not supported")}`}</p></article>`;
}
export function stageHeatmapMarkup(report, escapeHtml=value=>String(value)) {
  const labels={mas:"Full MAS",fixed:"Fixed priority",without_negotiation:"MAS without negotiation",mas_control:"MAS · unchanged",mas_perturbed:"MAS · disturbed",fixed_control:"Fixed · unchanged",fixed_perturbed:"Fixed · disturbed",control:"Unchanged observations",sensor_perturbed:"Changed sensor readings"};
  const stages={OFF:"Standby",FAN:"Air circulation",COOL1:"Low cooling",COOL2:"High cooling",HEAT1:"Low heating",HEAT2:"High heating"};
  return Object.entries(report.trials||{}).filter(([,trial])=>trial.actions?.length).map(([key,trial])=>{
    const actions=[...trial.actions].sort((a,b)=>Number(a.simulationStep)-Number(b.simulationStep));
    const units=Object.keys(actions[0].modes||{}), start=actions[0].simulationStep??0;
    const rows=units.map(uid=>`<tr><th scope="row">${escapeHtml(uid)}</th>${actions.map((action,i)=>{
      const mode=action.modes?.[uid]||"OFF", label=`Step ${action.simulationStep??start+i}: ${mode} · ${stages[mode]||mode}`;
      return `<td style="background:${colors[mode]||colors.OFF}" title="${escapeHtml(label)}"><span class="visually-hidden">${escapeHtml(label)}</span></td>`;
    }).join("")}</tr>`).join("");
    const legend=Object.entries(colors).map(([mode,color])=>`<span><i style="background:${color}"></i>${escapeHtml(stages[mode])} (${mode})</span>`).join("");
    return `<article class="heatmap-wrap"><h4>Collective stage allocation · ${escapeHtml(labels[key]||key)}</h4><div class="table-wrap"><table class="stage-heatmap"><caption>Simulation steps ${escapeHtml(start)}–${escapeHtml(actions.at(-1).simulationStep??start+actions.length-1)} · one column per five-minute interval</caption><tbody>${rows}</tbody></table></div><div class="stage-legend">${legend}</div></article>`;
  }).join("");
}
