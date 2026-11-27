import {buildingMarkup, decisionMarkup, latestAction, roomComfort, situationGuides} from "./components/live-building.js";
import {timelineMarkup, negotiationsMarkup} from "./components/agent-timeline.js";
import {supportingEvidence} from "./components/evidence-links.js";
import {agentDirectoryMarkup} from "./components/agent-directory.js";
import {request, setEvaluatorKey} from "./services/api.js";
import {createBuildingModel, roomName as buildingRoomName} from "./components/building-model.js";
import {featureMonitorMarkup} from "./components/mas-feature-monitor.js";
import {interventionTableMarkup} from "./components/intervention-table.js";
import {describeMessage, negotiationRows, groupMessages} from "./components/agent-message.js";
import {temperatureHistoryMarkup, comparativeMetricsMarkup, disturbanceChartMarkup, stageHeatmapMarkup} from "./components/time-series.js";
import {createApplicationState} from "./state/application-state.js";

const stages = {OFF:"Standby", FAN:"FAN · Air circulation", COOL1:"Cooling · low", COOL2:"Cooling · high", HEAT1:"Heating · low", HEAT2:"Heating · high"};
const units = [];
const experimentNames = {butterfly:"Butterfly-effect comparison", sensor_observation:"Sensor-only observation", emergence:"Emergent behaviour", cooling_failure:"Cooling fault detection", heating_failure:"Heating fault detection"};
const experimentTrials = {butterfly:4, sensor_observation:2, emergence:3, cooling_failure:3, heating_failure:3};
const $ = (selector) => document.querySelector(selector);
let state = null;
let actions = [];
let interventions = [];
let features = [];
let causalEvidence = [];
let selectedRoom = "";
let scenarios = {};
let buildingConfiguration = {};
let buildingModel = createBuildingModel();
let experimentId = sessionStorage.getItem("hvac-experiment-id");
let lastExperimentScenario = null;
let selectedFeature = null;
let initialized = false;
let connected = false;
let selectedGuide = null;
let historyLoading=false, historyStep=-1, historyError="", historyRun=null;
let activityLimit=150, activityLoading=false, activityStep=-1, interventionLoading=false, agentsLoading=false;
let topology=null, selectedAgent=null, experimentPolling=false, savingChange=false;
let roomSignature="";
const busy=new Set();
async function operation(name, action){
 if(busy.has(name))return;
 busy.add(name); if(state)render();
 try{return await action();}catch(error){notify(error.message,true);}finally{busy.delete(name);if(state)render();}
}
function elapsedLabel(seconds){return `${Math.floor(seconds/60)} simulated min`;}
function renderSchedule(){
 if(!state)return;
 const field=$("#apply-minute"),minute=Number(field.value),start=field.value===""?state.time_s/60:minute;
 field.min=String(state.time_s/60);
 $("#schedule-preview").textContent=`Requested application: ${start} simulated minutes (step ${Math.round(start/5)}). First committed result: ${start+5} minutes. ${state.running?"The current interval may finish before the request is accepted.":"The building is paused; advance or play to apply it."} Visits use five-minute multiples.`;
}
const applicationState = createApplicationState();

function esc(value) {
  return String(value ?? "—").replace(/[&<>"']/g, ch => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[ch]));
}
function notify(message, isError=false) {
  const box = $("#notice");
  box.textContent = message;
  box.classList.toggle("error", isError);
  box.hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { box.hidden = true; }, 6000);
}
function connection(ok, text) {
  $("#connection").classList.toggle("ok", ok);
  $("#connection span").textContent = text;
}
function availability(ok, message="") {
  connected=ok;
  $("#service-status").hidden=ok && Boolean(state?.agent_ready);
  $("#service-title").textContent=ok?"Waiting for the agent team":"Building connection unavailable";
  $("#service-message").textContent=ok?"The building is connected. The agent runtime must be ready before simulation steps can run.":
    `${message || "The simulation service could not be reached."} ${state?"Readings below are the last successful update and may be out of date.":"Live readings have not loaded."} Retry after the service is available.`;
  $("#dashboard").classList.toggle("disconnected",!ok);
  for(const button of document.querySelectorAll('.tool-form button:not([type="button"]), #download-export, #replay-packet, #reset-run, #speed-select'))button.disabled=!ok || Boolean(state?.experiment_running)||savingChange;
  if(!ok)for(const id of ["step","toggle-run","run-experiment"])$("#"+id).disabled=true;
}
function showView(name) {
  document.querySelectorAll(".view").forEach(section => { section.hidden = section.id !== `view-${name}`; });
  document.querySelectorAll(".tab").forEach(button => {button.classList.toggle("active", button.dataset.view === name);if(button.dataset.view===name)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");});
  if (name === "activity") refreshActivity(true).catch(error => notify(error.message, true));
  if(name==="agents")loadAgents().catch(error=>notify(error.message,true));
}
function renderScenarioDescription() {
  const scenario=scenarios[$("#scenario-select").value];
  $("#scenario-description").textContent=scenario?.description || "Choose a situation, then start a new run. Agents choose their own responses to the building conditions.";
}
function renderGuides(){
  $("#guided-situations").innerHTML=situationGuides.filter(g=>scenarios[g.scenario]).map(g=>`<button class="guide-option ${selectedGuide===g.scenario?"selected":""}" data-guide="${esc(g.scenario)}" aria-pressed="${selectedGuide===g.scenario}"><b>${esc(g.title)}</b><small>${esc(g.feature)}</small></button>`).join("");
}
function openEditor(id){
  showView("building"); $("#live-controls").open=true;
  const zone=state?.units?.[selectedRoom]?.zone_id;
  if(id==="occupancy-form" && zone){$("#occupancy-zone").value=zone;updateOccupancyControls();}
  if(id==="fault-form" && selectedRoom)$("#fault-unit").value=selectedRoom;
  if(id==="room-condition-form" && zone)$("#environment-zone").value=zone;
  const form=document.getElementById(id);
  form.scrollIntoView({behavior:"smooth",block:"center"});
  form.querySelector("select, input")?.focus({preventScroll:true});
}
function roomName(uid) { return buildingRoomName(buildingModel, uid); }
function stageName(mode) { return stages[mode] || mode || "Unknown"; }
function scenarioTitle(key) { return scenarios[key]?.title || key || "—"; }

async function loadConfiguration() {
  [scenarios, buildingConfiguration] = await Promise.all([request("/scenarios"), request("/building/configuration")]);
  buildingModel = createBuildingModel(buildingConfiguration);
  units.splice(0, units.length, ...buildingModel.unitIds);
  const options = Object.entries(scenarios).map(([key, item]) => `<option value="${esc(key)}">${esc(item.title || key)}</option>`).join("");
  $("#scenario-select").innerHTML = options;
  $("#fault-unit").innerHTML = units.map(uid => `<option value="${uid}">${uid}</option>`).join("");
  const zones = buildingModel.zoneIds;
  const zoneOptions = zones.map(zone => {
    const detail=buildingModel.unitDetails[buildingModel.zones[zone]?.unit_ids?.[0]];
    return `<option value="${esc(zone)}">${esc(detail?.areaName || zone)} · ${esc(zone)}</option>`;
  }).join("");
  $("#experiment-zone").innerHTML = zoneOptions;
  $("#occupancy-zone").innerHTML = zoneOptions;
  $("#occupancy-source").innerHTML = zoneOptions;
  $("#override-unit").innerHTML = units.map(uid => `<option value="${uid}">${uid}</option>`).join("");
  $("#environment-zone").innerHTML=zoneOptions;
  updateOverrideModes();
  renderScenarioDescription(); renderGuides();
}
async function loadAgents(){
 if(agentsLoading)return;agentsLoading=true;
 try{const next=await request("/agents/topology");topology=next;
 $("#agent-directory").innerHTML=agentDirectoryMarkup(topology,esc,selectedAgent);
 }finally{agentsLoading=false;}
}
async function refreshInterventions(){
 if(!state||interventionLoading)return;interventionLoading=true;
 try{const run=state.runId, next=await request(`/interventions?run_id=${encodeURIComponent(run)}`);
 if(state?.runId!==run)return;
 interventions=next.interventions||[];renderInterventions();
 }finally{interventionLoading=false;}
}
async function refreshHistory(force=false){
 if(!state||historyLoading||(!force&&historyRun===state.runId&&historyStep>=state.step))return;
 const run=state.runId, step=state.step,generation=applicationState.generation;historyLoading=true;
 $("#refresh-status").textContent="Current readings are live. Updating recorded evidence…";
 try{
  const query=`?run_id=${encodeURIComponent(run)}`;
  const [nextActions,nextFeatures,nextEvidence,nextEvents]=await Promise.all([
   request(`/simulation/actions${query}&limit=200`),request(`/mas/features${query}`),
   request(`/evidence${query}&limit=180`),request(`/events${query}&limit=200`)]);
  if(state?.runId!==run||generation!==applicationState.generation)return;
  actions=nextActions.filter(a=>(a.snapshot?.step??Number(a.simulationStep)+1)<=step);
  features=nextFeatures.features||[];
  causalEvidence=(nextEvidence.evidence||[]).filter(e=>e.simulationStep==null||e.simulationStep<step||e.kind==="INTERVENTION");
  applicationState.events=nextEvents.filter(e=>e.simulationStep==null||e.simulationStep<step);
  historyStep=step;historyRun=run;historyError="";
  renderFeatureMonitor();renderCausalTimeline();renderRooms();renderRoomDetail();renderDecision();
 }catch(error){historyError=error.message;}
 finally{historyLoading=false;renderRefreshStatus();}
}
function renderRefreshStatus(){
 if(!state)return;
 $("#refresh-status").textContent=`Readings updated ${new Date().toLocaleTimeString()} · Recorded history through ${Math.max(0,historyStep)*5} simulated minutes.${historyLoading?" Loading evidence…":""}${historyStep<state.step?" History is catching up; current readings remain live.":""}${historyError?` Evidence unavailable: ${historyError}`:""}`;
}
async function refreshActivity(force=false){
 if(!state||activityLoading||(!force&&activityStep>=state.step))return;
 const run=state.runId;activityLoading=true;
 try{
  const messages=await request(`/agents/messages?run_id=${encodeURIComponent(run)}&limit=${activityLimit}`);
  if(state?.runId!==run)return;
  applicationState.messages=messages.filter(m=>m.simulationStep==null||m.simulationStep<state.step);
  activityStep=state.step;loadActivity();
 }finally{activityLoading=false;}
}
async function refresh(){
 if(!initialized||applicationState.refreshing)return;
 applicationState.refreshing=true;
 const generation=applicationState.generation;
 try{
  const next=await request("/simulation/state");
  if(generation!==applicationState.generation)return;
  const changed=state?.runId!==next.runId;
  state=next;applicationState.runId=next.runId;
  if(changed){
   selectedFeature=null;actions=[];features=[];causalEvidence=[];interventions=[];
   applicationState.messages=[];applicationState.events=[];historyStep=-1;historyRun=null;activityStep=-1;roomSignature="";
   $("#scenario-select").value=Object.keys(scenarios).find(key=>scenarioTitle(key)===state.scenario)||$("#scenario-select").value;
   renderScenarioDescription();renderFeatureMonitor();renderCausalTimeline();
   loadPriorPackets().catch(error=>notify(error.message,true));
  }
  connection(state.agent_ready,state.agent_ready?"Agents connected":"Waiting for agents");availability(true);render();renderRefreshStatus();
  refreshHistory().catch(error=>notify(error.message,true));
  if(!$("#view-activity").hidden)refreshActivity().catch(error=>notify(error.message,true));
 }catch(error){
  if(error.status===401){showEvaluatorAccess(error.message);return;}
  connection(false,"Building disconnected");availability(false,error.message);
 }finally{applicationState.refreshing=false;}
}
function render() {
  if (!state) return;
  if (!state.units[selectedRoom]) selectedRoom = units.find(uid => state.units[uid]) || units[0] || "";
  $("#sim-time").textContent = `${Math.round(state.time_s / 60)} min · ${state.running ? "Running" : "Paused"}`;
  $("#agent-status").textContent = state.agent_ready ? "Ready" : "Offline";
  $("#agent-count").textContent = state.agent_ready ? `${(state.agents || []).length} SPADE agents responding` : "Waiting for the SPADE runtime";
  $("#power").textContent = `${Number(state.power_kw || 0).toFixed(1)} / ${Number(state.power_limit_kw).toFixed(1)} kW`;
  $("#energy").textContent = `${Number(state.energy_kwh || 0).toFixed(2)} kWh`;
  const designCount = Object.values(state.zones || {}).reduce((sum, zone) => sum + Number(zone.design_occupancy || 0), 0);
  $("#occupancy-summary").textContent = `${state.building_occupancy || 0} / ${designCount}`;
  $("#outdoor-summary").textContent = `${(Number(state.weather?.outdoor_c) * 9 / 5 + 32).toFixed(1)}°F`;
  if($("#humidity-summary"))$("#humidity-summary").textContent=`${Number(state.weather?.humidity||0).toFixed(0)}% RH`;
  $("#overdesign-summary").textContent = `${Object.values(state.zones || {}).filter(zone => zone.over_design_occupancy).length} zones`;
  $("#step").disabled = !state.agent_ready || state.running || state.experiment_running || busy.size>0 || savingChange || state.execution?.status==="processing";
  $("#reset-run").disabled = Boolean(state.experiment_running)||busy.size>0 || savingChange||state.execution?.status==="processing";
  $("#toggle-run").disabled = (!state.agent_ready&&!state.running) || state.experiment_running || busy.size>0 || savingChange;
  $("#toggle-run").textContent = state.running ? "Pause simulation" : "Run automatically";
  if($("#speed-select"))$("#speed-select").value=String(state.step_interval_seconds||2);
  renderInterventions();
  renderCurrentConditions();
  $("#run-experiment").disabled = !state.agent_ready || state.experiment_running || busy.size>0 || savingChange;
  renderRooms();
  renderRoomDetail();
  renderDecision();
  renderExperimentDescription();
  renderOccupancyPreview();
  if(!connected)availability(false);
  renderExecution();renderSchedule();
}
function renderCausalTimeline() {
  const host = $("#causal-timeline");
  if (!host) return;
  const selected=features.find(item=>item.feature===selectedFeature);
  let filtered=supportingEvidence(causalEvidence,selected);
 if(!selected){
  const seen=new Map();filtered=filtered.filter(row=>{if(!row.kind.startsWith("MESSAGE_"))return true;
   if(row.kind!=="MESSAGE_PROCESSED")return false;const count=seen.get(row.simulationStep)||0;seen.set(row.simulationStep,count+1);return count<3;});
 }
  const phase={INTERVENTION:0,OBSERVATION:1,LOCAL_DECISION:3,NEGOTIATION:4,COMMITTED_ACTION:5,PHYSICAL_OUTCOME:6};
  const recent=[...filtered].sort((a,b)=>(b.simulationStep??-1)-(a.simulationStep??-1)||(phase[a.kind]??2)-(phase[b.kind]??2)).slice(0,30);
  $("#clear-feature").hidden=!selectedFeature;
  $("#evidence-filter").textContent=selectedFeature?`Showing supporting records for ${selectedFeature.replaceAll("_"," ")}. A badge is an evidence classification, not a guarantee of a successful outcome.`:"Recorded intervals, newest first; each interval follows observations, representative communications, decisions and outcomes. Full message delivery records are in Agent evidence.";
  host.innerHTML = recent.length ? timelineMarkup(recent,esc) : `<p class="empty-state">${selectedFeature?"No linked evidence is available for this feature yet. Comparative claims need completed matched trials.":"Advance a step or apply a change to begin the recorded story."}</p>`;
}

function renderCurrentConditions() {
  const host = $("#current-conditions");
  if (!host) return;
  const alerts = Object.entries(state.zones || {}).filter(([, zone]) => zone.over_design_occupancy)
    .map(([zoneId, zone]) => `<li><b>${esc(zoneId)} exceeds design occupancy</b><span>${Number(zone.occupancy)} occupants against ${Number(zone.design_occupancy)} design; its agent is evaluating thermal demand.</span></li>`);
  const circulation = Object.entries(state.units || {}).filter(([uid, unit]) => unit.actual_mode === "FAN" && Number(unit.reading?.occupancy) === 0)
    .map(([uid]) => `<li><b>${esc(roomName(uid))} is circulating air</b><span>The zone is unoccupied; FAN runs the blower without mechanical heating or cooling.</span></li>`);
  const comfort=Object.entries(state.zones||{}).filter(([,z])=>roomComfort(z).kind!=="comfortable")
    .map(([id,z])=>`<li><b>${esc(id)} · ${esc(roomComfort(z).label)}</b><span>Room ${Number(z.temperature_f).toFixed(1)}°F; current target ${Number(z.effective_heat_setpoint_f).toFixed(1)}–${Number(z.effective_cool_setpoint_f).toFixed(1)}°F.</span></li>`);
  const faults=Object.entries(state.units||{}).filter(([,u])=>u.equipment_condition&&u.equipment_condition!=="HEALTHY")
    .map(([uid,u])=>`<li><b>${esc(roomName(uid))} · ${esc(u.equipment_condition.toLowerCase())}</b><span>Simulated equipment condition. Diagnostic confirmation is recorded separately in agent evidence.</span></li>`);
  const all=alerts.concat(faults,comfort,circulation);
  host.innerHTML=all.length?`<ul>${all.join("")}</ul>`:'<p class="subtle">All reported room temperatures are within their current targets. No above-plan occupancy or equipment condition is reported.</p>';
}

function renderFeatureMonitor() {
  const host = $("#feature-monitor");
  if (!host) return;
  const markup=featureMonitorMarkup(features, esc, selectedFeature);
  if(host.innerHTML!==markup)host.innerHTML=markup;
}
function renderInterventions() {
  const host = $("#intervention-list");
  if (!host) return;
  host.innerHTML = interventionTableMarkup(interventions, esc);
}
async function submitIntervention(kind,payload){
 if(!connected||!state)throw new Error("Connect the building before scheduling a change.");
 if(savingChange)throw new Error("A change is still being saved. Wait for its acceptance.");
 if(state.experiment_running)throw new Error("Wait for the comparison to finish before changing the live building.");
 const minute=$("#apply-minute").value;
 if(kind!=="telemetry"&&minute!==""){
  if(!$("#apply-minute").checkValidity()||Number(minute)<state.time_s/60)throw new Error("Choose a future simulated minute in five-minute multiples.");
  payload.at_step=Number(minute)/5;
 }
 savingChange=true;render();
 document.querySelectorAll('.tool-form button[type="submit"]').forEach(b=>b.disabled=true);
 try{
  const result=await request("/interventions",{method:"POST",body:JSON.stringify({kind,[kind]:payload})});
  notify(`Change accepted · ${result.interventionId||result.operationId}. Applies at step ${result.simulationStep} (${result.apply_at_minutes??result.simulationStep*5} simulated min); result after ${result.visible_after_minutes??(result.simulationStep+1)*5} min.`,false);
  await refreshInterventions();
  return result;
 }finally{savingChange=false;availability(connected);render();}
}
function renderRooms() {
  const host=$("#rooms"), markup=buildingMarkup(buildingModel,state,actions,selectedRoom,esc);
  if(host.innerHTML!==markup){
    const focused=document.activeElement?.closest("[data-room]")?.dataset.room;
    host.innerHTML=markup;
    if(focused)[...host.querySelectorAll("[data-room]")].find(button=>button.dataset.room===focused)?.focus({preventScroll:true});
  }
}
function renderRoomDetail() {
  const unit = state.units[selectedRoom];
  if (!unit) return;
  const zone = state.zones[unit.zone_id];
  const signature=JSON.stringify([selectedRoom,unit,zone,actions.at(0)?.actionId,actions.length]);
  if(signature===roomSignature)return;
  roomSignature=signature;
  const reading = unit.reading;
  const configured = buildingModel.unitDetails[selectedRoom]?.zone?.thermostat;
  const equipment = buildingModel.unitDetails[selectedRoom]?.unit;
  const fanDetail = unit.actual_mode === "FAN" ? `<p class="subtle">FAN circulates room air · compressor OFF · heating OFF · blower ON · mechanical conditioning 0 kW · electrical demand ${Number(reading.power).toFixed(2)} kW</p>` : "";
  $("#room-detail").innerHTML = `<p class="eyebrow">SELECTED ROOM · LIVE READING</p><h2>${esc(roomName(selectedRoom))}</h2>
    <div class="reading-grid"><div><span>Temperature</span><b>${Number(zone.temperature_f).toFixed(1)}°F</b></div>
    <div><span>Preferred range when occupied</span><b>${Number(zone.occupied_heat_setpoint_f).toFixed(1)}–${Number(zone.occupied_cool_setpoint_f).toFixed(1)}°F</b></div>
    <div><span>Target range right now</span><b>${Number(zone.effective_heat_setpoint_f).toFixed(1)}–${Number(zone.effective_cool_setpoint_f).toFixed(1)}°F</b></div>
    <div><span>Occupancy</span><b>${zone.occupancy} / ${zone.design_occupancy} design${zone.over_design_occupancy ? " · over design" : ""}</b></div>
    <div><span>Occupancy policy</span><b>${esc(String(zone.occupancy_state||"not recorded").replaceAll("_", " "))}</b></div>
    <div><span>Equipment condition</span><b>${esc(unit.equipment_condition || (unit.available ? "HEALTHY" : "OFFLINE"))}</b></div>
    <div><span>Requested / approved</span><b>${esc(stageName(state.units[selectedRoom].requested_mode))} / ${esc(stageName(state.units[selectedRoom].approved_mode))}</b></div>
    <div><span>Equipment</span><b>${esc(stageName(unit.actual_mode))}</b></div>
    <div><span>Electrical demand</span><b>${Number(reading.power).toFixed(2)} kW</b></div>
    ${configured ? `<div><span>Area</span><b>${esc(buildingModel.unitDetails[selectedRoom]?.area?.name || "—")}</b></div>` : ""}</div>
    <p class="subtle">Observed mode ${esc(reading.mode)} · Supply ${Number(reading.supplyTemp).toFixed(1)}°F · ${unit.available ? "Unit online" : "Unit offline"}${equipment ? ` · ${equipment.nominal_tonnage} ton` : ""}</p>${fanDetail}`;
  renderHistory();
}
function renderHistory() {
  const host = $("#history");
  host.innerHTML=temperatureHistoryMarkup(actions,selectedRoom,interventions,esc,buildingConfiguration,applicationState.events);
}
function renderDecision() {
  $("#decision").innerHTML=decisionMarkup(latestAction(actions,selectedRoom),selectedRoom,roomName(selectedRoom),esc);
}
function renderExperimentDescription() {
  const key = $("#experiment-scenario").value;
  const text = {
    butterfly:"Run matched physical temperature or occupancy disturbances against the same building state. Propagation is measured; the experiment does not assume a butterfly effect occurred.",
    sensor_observation:"Compare the normal MAS response with a sensor-only perturbation. This changes observed telemetry, not the physical plant, and is not classified as a butterfly-effect trial.",
    emergence:"Compare negotiation, no negotiation, and fixed priority under the same shared electrical budget.",
    cooling_failure:"Degrade a cooling unit and observe how the diagnostic agent detects the fault over repeated telemetry.",
    heating_failure:"Degrade a heating unit and observe how the diagnostic agent detects the fault over repeated telemetry.",
  }[key];
  if (key !== lastExperimentScenario) {
    $("#experiment-steps").value = ({butterfly:20, emergence:48, cooling_failure:12, heating_failure:12})[key] || 20;
    $("#experiment-cap").value = "";
    lastExperimentScenario = key;
  }
  $("#experiment-description").textContent = text;
  $("#experiment-trials").textContent = `${experimentTrials[key]} matched trials · ${Number($("#experiment-steps").value)*5} simulated minutes per trial (${ $("#experiment-steps").value} steps). The live building pauses during this comparison.`;
  $("#disturbance-controls").hidden = !["butterfly", "sensor_observation"].includes(key);
  for(const option of $("#experiment-disturbance-kind").options)option.disabled=key==="sensor_observation"?option.value!=="sensor":option.value==="sensor";
  if (key === "sensor_observation") $("#experiment-disturbance-kind").value = "sensor";
  if (key === "butterfly" && $("#experiment-disturbance-kind").value === "sensor") $("#experiment-disturbance-kind").value = "temperature";
  updateExperimentDisturbanceControls();
}
function updateExperimentDisturbanceControls() {
  const kind = $("#experiment-disturbance-kind").value;
  const occupancy = kind === "occupancy_pulse" || kind === "occupancy_transition";
  $("#disturbance-delta-label").hidden = occupancy;
  $("#disturbance-count-label").hidden = !occupancy;
  $("#disturbance-duration-label").hidden = kind !== "occupancy_pulse";
  $("#sensor-field-label").hidden = kind !== "sensor";
  if (kind === "sensor") $("#disturbance-delta-label").firstChild.textContent = "Sensor reading change (°F)";
  else $("#disturbance-delta-label").firstChild.textContent = "Temperature change (°F)";
}
function renderExperimentReport(report) {
  const host = $("#experiment-result");
  if (report.status === "running") {
    const count = report.trial_count || 1;
    const index = report.trial_number || 1;
    const steps = report.steps_total || Number($("#experiment-steps").value);
    const done = report.steps_done || 0;
    const progress = Math.max(0, Math.min(100, ((index - 1 + done / steps) / count) * 100));
    $("#experiment-progress").hidden = false;
    $("#experiment-progress").innerHTML = `<div class="progress-label"><b>${esc(report.trial || "Preparing live experiment")}</b><span>${index}/${count} trials · ${done}/${steps} intervals</span></div><div class="progress"><i style="width:${progress}%"></i></div>`;
    host.innerHTML = "<p class='subtle'>The backend and SPADE agents are advancing the experiment now.</p>";
  } else if (report.status === "failed") {
    $("#experiment-progress").hidden = true;
    host.innerHTML = `<p class="error-text">Experiment failed: ${esc(report.error || "unknown error")}</p>`;
    clearExperiment();
  } else if (report.status === "completed") {
    $("#experiment-progress").hidden = true;
    const comparisons=Object.entries(report.comparisons||{}).map(([name,value])=>`<h3>${esc(name)} comparison</h3>${disturbanceChartMarkup(value,esc)}`).join("");
    host.innerHTML = `<div class="report"><p class="eyebrow">LIVE RESULT · ${esc(experimentNames[report.scenario] || report.scenario)}</p><p>${esc(report.interpretation || "Completed successfully.")}</p><p class="subtle">${Number(report.steps) * 5} simulated minutes per trial · start state: ${esc(report.starting_state_source || "scenario")} · run ${esc(report.experimentId)}</p>${report.scenario==="emergence"?'<p class="editor-context">Emergence is still under evaluation. The report measures interaction and allocation patterns; completion alone does not establish emergent behaviour.</p>':""}<details><summary>How to read these measures</summary><p>Lower occupied discomfort means less temperature deviation experienced by people, accumulated over time. It is measured in person·°F·h. Energy is cumulative electricity use. Longest unmet demand is the longest wait for a requested setting. Higher need-adjusted service means more justified high-stage requests were served. No single metric establishes a MAS feature.</p></details><h3>Measured trial outcomes</h3>${comparativeMetricsMarkup(report,esc)}${comparisons}${stageHeatmapMarkup(report,esc)}<details><summary>Raw experiment report</summary><pre>${esc(JSON.stringify(report, null, 2))}</pre></details></div>`;
    clearExperiment();
    refreshHistory(true);
  }
}
function clearExperiment() { experimentId = null; sessionStorage.removeItem("hvac-experiment-id"); }
function updateOverrideModes() {
  const uid = $("#override-unit").value || selectedRoom;
  const unit = (buildingConfiguration.equipment || []).find(item => item.unit_id === uid);
  const supported = (unit?.stages || []).filter(stage => stage.supported).map(stage => stage.name);
  const values = [...new Set(["OFF", ...supported])];
  $("#override-mode").innerHTML = '<option value="">Keep current stage</option>' +
    values.map(mode => `<option value="${esc(mode)}">${esc(stageName(mode))}</option>`).join("");
  $("#override-temp").value = "";
}
async function loadPriorPackets() {
  const uid = $("#override-unit").value || selectedRoom;
  const runId = applicationState.runId;
  if (!runId || !uid) return;
  const rows = await request(`/telemetry?run_id=${encodeURIComponent(runId)}&unit=${encodeURIComponent(uid)}&limit=12`);
  if (runId !== applicationState.runId || uid !== ($("#override-unit").value || selectedRoom)) return;
  $("#prior-packet").innerHTML = rows.length
    ? rows.map(row => `<option value="${esc(row.packetId)}">Step ${esc(row.simulationStep)} · ${esc(row.source)} · ${Number(row.data.avgTemp).toFixed(1)}°F</option>`).join("")
    : `<option value="">No packets saved for this unit yet</option>`;
}
async function pollExperiment() {
  if (!experimentId||experimentPolling) return;
  experimentPolling=true;
  try { renderExperimentReport(await request(`/experiments/${encodeURIComponent(experimentId)}`)); }
  catch (error) { $("#experiment-progress").hidden = true; $("#experiment-result").innerHTML = `<p class="error-text">Unable to refresh the report: ${esc(error.message)}. The comparison may still be running; retrying.</p>`; if(error.status===404)clearExperiment(); }
  finally{experimentPolling=false;}
}
async function loadActivity() {
  const messages=groupMessages(applicationState.messages), events=applicationState.events;
  $("#activity-coverage").textContent=`${messages.length} logical messages from the latest ${applicationState.messages.length} lifecycle records. Load more for earlier history. Raw lifecycle records remain in the export.`;
  $("#load-more-activity").disabled=activityLimit>=5000;
  $("#messages").innerHTML = messages.length ? messages.map(m => `<tr><td>${esc(m.simulationStep)}</td><td>${esc(m.sender)}</td><td>${esc(m.receiver)}</td><td>${esc(m.protocol || m.ontology || "—")}</td><td class="payload"><b>${esc(m.delivery?.join(" · ")||m.status || "sent")}</b> · ${esc(describeMessage(m))}<details><summary>Technical details</summary><p>Conversation: ${esc(m.conversationId)} · ${esc(m.command)}</p><pre>${esc(JSON.stringify(m.records||m.payload,null,2))}</pre></details></td></tr>`).join("") : `<tr><td colspan="5">No messages recorded yet. Advance the simulation to create agent activity.</td></tr>`;
  $("#events").innerHTML = events.length ? events.map(e => `<tr><td>${esc(e.simulationStep)}</td><td>${esc(e.unitId || "—")}</td><td>${esc(e.kind)}</td><td>${esc(e.status)}</td></tr>`).join("") : `<tr><td colspan="4">No events recorded for this run yet.</td></tr>`;
  $("#negotiations").innerHTML=negotiationsMarkup(negotiationRows(applicationState.messages,events,actions),esc);
}
async function startScenario() {
  const key = $("#scenario-select").value;
  if(!connected)return;
  applicationState.generation++;
  await request("/simulation/reset", {method:"POST", body:JSON.stringify({scenario:key})});
  applicationState.generation++;
  notify(`Started ${scenarioTitle(key)}.`);
  await refresh();
}
async function toggleRun() {
  const endpoint = state?.running ? "/simulation/pause" : "/simulation/resume";
  await request(endpoint, {method:"POST", body:"{}"});
  await refresh();
}
async function setPlaybackSpeed(seconds) {
  await request("/simulation/speed",{method:"POST",body:JSON.stringify({interval_seconds:Number(seconds)})});
  await refresh();
}
async function launchExperiment() {
  const scenario = $("#experiment-scenario").value;
  const fields = [$("#experiment-steps"), $("#experiment-cap")];
  if($("#compare-current").checked && state?.running){notify("Pause the building before comparing its current state.",true);return;}
  const kind = $("#experiment-disturbance-kind").value;
  if (["butterfly", "sensor_observation"].includes(scenario)) {
    fields.push($("#experiment-zone"));
    fields.push(kind === "temperature" || kind === "sensor" ? $("#disturbance-delta") : $("#disturbance-count"));
    if (kind === "occupancy_pulse") fields.push($("#disturbance-duration"));
  }
  const invalid = fields.find(field => !field.checkValidity());
  if (invalid) { invalid.reportValidity(); return; }
  const payload = {scenario, steps:Number($("#experiment-steps").value),
                   compare_from_current:$("#compare-current").checked};
  if (scenario === "sensor_observation") payload.base_scenario = $("#scenario-select").value;
  const powerCap = $("#experiment-cap").value;
  if (powerCap) payload.power_limit_kw = Number(powerCap);
  if (["butterfly", "sensor_observation"].includes(scenario)) {
    const disturbance = {kind, zone_id:$("#experiment-zone").value, at_step:1};
    if (kind === "temperature" || kind === "sensor") disturbance.delta_f = Number($("#disturbance-delta").value);
    if (kind === "sensor") disturbance.sensor_field = $("#sensor-field").value;
    if (kind === "occupancy_pulse" || kind === "occupancy_transition") disturbance.occupants = Number($("#disturbance-count").value);
    if (kind === "occupancy_pulse") disturbance.duration_minutes = Number($("#disturbance-duration").value);
    payload.disturbance = disturbance;
  }
  const result = await request("/experiments/run", {method:"POST", body:JSON.stringify(payload)});
  experimentId = result.experimentId;
  sessionStorage.setItem("hvac-experiment-id", experimentId);
  $("#experiment-result").innerHTML = "";
  await pollExperiment();
  await refresh();
}
function download(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type:"application/json"}));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

document.querySelectorAll(".tab").forEach(button => button.addEventListener("click", () => showView(button.dataset.view)));
$("#rooms").addEventListener("click", event => {
  const card = event.target.closest("[data-room]");
  if (card) { selectedRoom = card.dataset.room; renderRooms(); renderRoomDetail(); renderDecision(); }
});
$("#step").addEventListener("click",()=>operation("step",async()=>{await request("/simulation/step",{method:"POST",body:"{}"});await refresh();}));
$("#reset-run").addEventListener("click",()=>operation("reset",startScenario));
$("#toggle-run").addEventListener("click",()=>operation("playback",toggleRun));
$("#experiment-scenario").addEventListener("change", renderExperimentDescription);
$("#experiment-disturbance-kind").addEventListener("change", updateExperimentDisturbanceControls);
$("#experiment-steps").addEventListener("input", renderExperimentDescription);
$("#run-experiment").addEventListener("click", () => operation("experiment",launchExperiment));
$("#refresh-activity").addEventListener("click",()=>refreshActivity(true).catch(error=>notify(error.message,true)));
$("#override-unit").addEventListener("change", () => { updateOverrideModes(); loadPriorPackets().catch(error => notify(error.message, true)); });
$("#override-form").addEventListener("submit", async event => {
  event.preventDefault();
  const uid = $("#override-unit").value;
  const original = state?.units?.[uid]?.reading;
  if (!original) { notify("Wait for the live building state to load first.", true); return; }
  const fields = {};
  const temperatureText=$("#override-temp").value;
  const temperature = temperatureText===""?null:Number(temperatureText);
  const mode = $("#override-mode").value;
  if (temperature!==null && temperature !== original.avgTemp) fields.avgTemp = temperature;
  if (mode && mode !== original.mode) fields.mode = mode;
  if(!Object.keys(fields).length){notify("Change a reading before queuing an observation edit.",true);return;}
  try {
    const result = await submitIntervention("telemetry", {unit_id:uid, fields, repeats:Number($("#override-repeats").value)});

    await refresh();
  } catch (error) { notify(error.message, true); }
});
$("#replay-packet").addEventListener("click", async () => {
  const packetId = $("#prior-packet").value;
  if (!packetId) { notify("Select a saved packet to replay.", true); return; }
  try { const result = await request("/telemetry/replay", {method:"POST", body:JSON.stringify({packet_id:packetId})}); notify(`Packet replay queued for step ${result.simulationStep}.`); await refresh(); }
  catch (error) { notify(error.message, true); }
});
$("#fault-kind").addEventListener("change", updateFaultMagnitude);
function updateOccupancyControls() {
  const kind = $("#occupancy-kind").value;
  $("#occupancy-source-label").hidden = kind !== "transfer";
  $("#occupancy-duration-label").hidden = kind !== "temporary_add";
  $("#occupancy-count-label").hidden = kind === "restore_schedule";
  $("#occupancy-count").required = kind !== "restore_schedule";
  $("#occupancy-duration").required = kind === "temporary_add";
  $("#occupancy-count").min = kind === "set" ? "0" : "1";
  const destination = $("#occupancy-zone").value;
  const source = $("#occupancy-source");
  [...source.options].forEach(option => { option.disabled = option.value === destination; });
  if (source.value === destination) source.value = [...source.options].find(option => !option.disabled)?.value || "";
  renderOccupancyPreview();
}
function renderOccupancyPreview() {
  const host=$("#occupancy-preview"), zoneId=$("#occupancy-zone")?.value;
  const zone=state?.zones?.[zoneId];
  if($("#occupancy-current"))$("#occupancy-current").textContent=zone?`Current: ${zone.occupancy} people · Planned: ${zone.design_occupancy} people · ${zoneId}`:"Current occupancy is unavailable until the building connects.";
  if(!host||!zone){if(host)host.textContent="Current occupancy will be shown when the run loads.";return;}
  const kind=$("#occupancy-kind").value, count=Number($("#occupancy-count").value||0);
  let next=Number(zone.occupancy||0), text="";
  if(kind==="set")next=count;
  else if(kind==="arrival"||kind==="temporary_add")next+=count;
  else if(kind==="departure")next-=count;
  else if(kind==="transfer"){
    const source=$("#occupancy-source").value, sourceZone=state.zones[source];
    const remaining=Number(sourceZone?.occupancy||0)-count;
    text=`Transfer ${count} people from ${source} (${remaining} remaining) to ${zoneId} (${next+count}). `;
    if(remaining<0)text+=`Transfer exceeds the source count by ${Math.abs(remaining)}. `;
  } else if(kind==="restore_schedule") text=`Restore the scenario schedule for ${zoneId}. `;
  const over=kind==="transfer"?next+count:Number(next);
  const above=kind==="transfer"?over>Number(zone.design_occupancy):next>Number(zone.design_occupancy);
  if(kind==="departure"&&next<0)text+=`Departure exceeds the current count by ${Math.abs(next)}. `;
  host.textContent=`${text}${kind==="transfer"||kind==="restore_schedule"?"":`${zoneId} will have ${next} occupants. `}Design occupancy is ${zone.design_occupancy}.${above?` Above design by ${over-Number(zone.design_occupancy)}; full actual occupancy is modeled.`:""}`;
}
function updateFaultMagnitude() {
  const kind=$("#fault-kind").value, degradation=["cooling_degradation","heating_degradation"].includes(kind);
  const sensor=["room_sensor_bias","supply_sensor_bias"].includes(kind);
  $("#fault-magnitude-label").textContent=degradation?"Remaining capacity (%)":sensor?"Sensor bias (°F)":"Magnitude";
  $("#fault-magnitude-help").textContent=degradation?`${$("#fault-magnitude").value}% remaining means ${100-Number($("#fault-magnitude").value)}% capacity lost.`:sensor?"Positive and negative sensor bias values are supported.":"This fault does not use a magnitude.";
  $("#fault-magnitude").min=sensor?"-25":"0";
  $("#fault-magnitude").max=degradation?"100":sensor?"25":"100";
  $("#fault-magnitude").disabled=!(degradation||sensor);
}
$("#occupancy-kind").addEventListener("change", updateOccupancyControls);
$("#occupancy-zone").addEventListener("change", updateOccupancyControls);
$("#occupancy-form").addEventListener("submit", async event => {
  event.preventDefault();
  const kind = $("#occupancy-kind").value;
  const zone = $("#occupancy-zone").value;
  if(!state||!connected){notify("Wait for the building connection before changing occupancy.",true);return;}
  const action = {kind};
  if (kind === "transfer") {
    action.source_zone_id = $("#occupancy-source").value;
    action.destination_zone_id = zone;
    action.count = Number($("#occupancy-count").value);
    if(action.count>Number(state.zones[action.source_zone_id]?.occupancy||0)){notify("Transfer count exceeds the source zone's current occupancy.",true);return;}
  } else if (kind !== "restore_schedule") {
    action.zone_id = zone;
    action.count = Number($("#occupancy-count").value);
    if(kind==="departure"&&action.count>Number(state.zones[zone]?.occupancy||0)){notify("Departure count exceeds the zone's current occupancy.",true);return;}
    if (kind === "temporary_add") action.duration_minutes = Number($("#occupancy-duration").value);
  } else action.zone_id = zone;
  try {
    const result = await submitIntervention("environment", {occupancy_actions:[action]});

    await refresh();
  } catch (error) { notify(error.message, true); }
});
$("#fault-form").addEventListener("submit", async event => {
  event.preventDefault();
  const kind = $("#fault-kind").value;
  const body = {unit_id:$("#fault-unit").value, kind};
  if (["cooling_degradation","heating_degradation"].includes(kind)) body.magnitude = Number($("#fault-magnitude").value)/100;
  else if (["room_sensor_bias","supply_sensor_bias"].includes(kind)) body.magnitude = Number($("#fault-magnitude").value);
  try { const result = await submitIntervention("fault", body);  await refresh(); }
  catch (error) { notify(error.message, true); }
});
$("#environment-form").addEventListener("submit", async event => {
  event.preventDefault();
  const body = {};
  const cap = $("#env-cap").value;
  const outdoor = $("#env-outdoor").value;
  const humidity=$("#env-humidity").value;
  if (cap) body.power_limit_kw = Number(cap);
  if (outdoor) body.outdoor_f = Number(outdoor);
  if (humidity) body.humidity=Number(humidity);
  if (!Object.keys(body).length) { notify("Enter a power budget, outdoor temperature, or humidity.", true); return; }
  try { const result = await submitIntervention("environment", body);  await refresh(); }
  catch (error) { notify(error.message, true); }
});
$("#room-condition-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const zoneId=$("#environment-zone").value, body={};
  const physical=$("#env-zone-temp").value, heat=$("#setpoint-heat").value, cool=$("#setpoint-cool").value;
  if(physical){
    if(state?.running){notify("Pause automatic playback before changing physical room temperature.",true);return;}
    body.zone_temperature_f={[zoneId]:Number(physical)};
  }
  if(heat||cool){
    const zone = state?.zones?.[zoneId];
    if (!zone) { notify("Wait for the current room targets to load.", true); return; }
    const queued = interventions.find(item => item.status === "QUEUED" && item.details?.setpoints_f?.[zoneId]);
    const [currentHeat, currentCool] = queued?.details.setpoints_f[zoneId]
      ?? [zone.occupied_heat_setpoint_f, zone.occupied_cool_setpoint_f];
    const pair=[heat?Number(heat):currentHeat,cool?Number(cool):currentCool];
    if(pair[0]>=pair[1]){notify("Heating target must remain below cooling target.",true);return;}
    body.setpoints_f={[zoneId]:pair};
  }
  if(!Object.keys(body).length){notify("Enter a room temperature or at least one comfort target.",true);return;}
  try{const result=await submitIntervention("environment",body);await refresh();}
  catch(error){notify(error.message,true);}
});
$("#speed-select").addEventListener("change",async event=>{
  try{await setPlaybackSpeed(event.target.value);notify(`Playback interval set to ${event.target.value} seconds.`);}
  catch(error){notify(error.message,true);}
});
$("#occupancy-count").addEventListener("input",renderOccupancyPreview);
$("#occupancy-source").addEventListener("change",renderOccupancyPreview);
$("#feature-monitor").addEventListener("click",event=>{
  const card=event.target.closest("[data-feature]");if(!card)return;
  selectedFeature=selectedFeature===card.dataset.feature?null:card.dataset.feature;
  renderFeatureMonitor();renderCausalTimeline();
  $("#evidence-panel").scrollIntoView({behavior:"smooth",block:"start"});
});
$("#download-export").addEventListener("click", async () => {
  try { const data = await request("/simulation/export"); download(`hvac-run-${data.runId}.json`, data); }
  catch (error) { notify(error.message, true); }
});

renderExperimentDescription();
updateExperimentDisturbanceControls();
updateOccupancyControls();
function showEvaluatorAccess(message) {
  initialized = false;
  setEvaluatorKey("");
  $("#dashboard").hidden = true;
  $("#evaluator-access").hidden = false;
  $("#evaluator-status").textContent = message;
  connection(false, "Evaluator access required");
}

async function initialize() {
  try {
    await loadConfiguration();
    $("#evaluator-access").hidden = true;
    $("#dashboard").hidden = false;
    initialized = true;
    await refresh();
  } catch (error) {
    if (error.status === 401) showEvaluatorAccess(error.message);
    else {
      $("#evaluator-status").textContent = error.message;
      $("#dashboard").hidden=false;
      connection(false,"Building disconnected");
      availability(false,error.message);
    }
  }
}

$("#evaluator-form").addEventListener("submit", async event => {
  event.preventDefault();
  const input = $("#evaluator-key");
  setEvaluatorKey(input.value);
  input.value = "";
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  try { await initialize(); }
  finally { button.disabled = false; }
});


$("#help-toggle").addEventListener("click",()=>{const open=$("#getting-started").hidden;$("#getting-started").hidden=!open;$("#help-toggle").setAttribute("aria-expanded",String(open));});
$("#retry-connection").addEventListener("click",async()=>{if(initialized)await refresh();else await initialize();});
$("#scenario-select").addEventListener("change",renderScenarioDescription);
$("#guided-situations").addEventListener("click",event=>{const button=event.target.closest("[data-guide]");if(!button)return;selectedGuide=button.dataset.guide;$("#scenario-select").value=selectedGuide;renderScenarioDescription();renderGuides();$("#guide-description").textContent=situationGuides.find(g=>g.scenario===selectedGuide).description;});
document.querySelectorAll("[data-editor]").forEach(button=>button.addEventListener("click",()=>openEditor(button.dataset.editor)));
document.querySelectorAll("[data-occupants]").forEach(button=>button.addEventListener("click",()=>{$("#occupancy-kind").value="set";$("#occupancy-count").value=button.dataset.occupants;updateOccupancyControls();}));
$("#fault-magnitude").addEventListener("input",updateFaultMagnitude);
$("#clear-feature").addEventListener("click",()=>{selectedFeature=null;renderFeatureMonitor();renderCausalTimeline();});
renderFeatureMonitor(); availability(false,"Connecting to the simulation service.");

await initialize();
setInterval(()=>initialized?refresh():($("#evaluator-access").hidden&&initialize()),1000);
setInterval(()=>{if(initialized)refreshInterventions().catch(()=>{});},3000);
setInterval(()=>{if(initialized)pollExperiment();},1500);

function renderExecution(){
 const e=state?.execution||{}, names={not_started:"Ready for the first interval",processing:"Agents are evaluating this interval",mas_committed:"MAS decision committed",fallback:"Backup controller used",failed:"Interval failed — no new state committed"};
 const host=$("#execution-status");host.className=`panel execution-status ${e.status||""}`;
 host.innerHTML=`<h2>${esc(names[e.status]||"Execution status unavailable")}</h2><p>${e.step==null?"No interval recorded.":`Step ${esc(e.step)}${e.duration_ms==null||e.status==="processing"?"":" · "+Number(e.duration_ms/1000).toFixed(1)+" seconds to commit"}`} · Backup intervals: ${Number(e.fallback_count||0)} · Last successful MAS step: ${esc(e.last_mas_step??"none")}</p>${e.status==="fallback"?"<p>The backup selected feasible equipment settings after the agents missed their deadline. Historical feature badges do not establish successful MAS control in this interval.</p>":""}${state.last_error?`<p>${esc(state.last_error)}</p>`:""}`;
}
$("#apply-minute").addEventListener("input",renderSchedule);
$("#load-more-activity").addEventListener("click",()=>{activityLimit=Math.min(5000,activityLimit+300);refreshActivity(true).catch(error=>notify(error.message,true));});
$("#refresh-agents").addEventListener("click",()=>loadAgents().catch(error=>notify(error.message,true)));
$("#agent-directory").addEventListener("click",event=>{const card=event.target.closest("[data-agent]");if(card)selectedAgent=card.dataset.agent;else if(event.target.closest("[data-clear-agent]"))selectedAgent=null;else return;$("#agent-directory").innerHTML=agentDirectoryMarkup(topology,esc,selectedAgent);});

setInterval(()=>{if(initialized&&!$("#view-agents").hidden)loadAgents().catch(()=>{});},5000);
