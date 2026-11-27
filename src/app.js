const API = (window.HVAC_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const units = ["RTU-A1", "RTU-B1", "RTU-B2", "RTU-C1", "RTU-D1", "RTU-D2"];
const stages = {OFF:"Idle", FAN:"Fan only", COOL1:"Cooling · low", COOL2:"Cooling · high", HEAT1:"Heating · low", HEAT2:"Heating · high"};
const areas = {A:"Meeting room", B:"Open office", C:"Private office", D:"Training room"};
const experimentNames = {butterfly:"Butterfly effect", emergence:"Emergent behaviour", cooling_failure:"Cooling fault detection", heating_failure:"Heating fault detection"};
const experimentTrials = {butterfly:4, emergence:3, cooling_failure:3, heating_failure:3};
const $ = (selector) => document.querySelector(selector);
let state = null;
let actions = [];
let selectedRoom = "RTU-B1";
let scenarios = {};
let buildingConfiguration = {};
let experimentId = sessionStorage.getItem("hvac-experiment-id");
let refreshing = false;
let lastExperimentScenario = null;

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
function errorMessage(detail) {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail.map(item => {
      if (typeof item === "string") return item;
      if (!item || typeof item !== "object") return String(item);
      const location = Array.isArray(item.loc) ? item.loc.filter(part => part !== "body").join(".") : "";
      return [location, item.msg || item.message || JSON.stringify(item)].filter(Boolean).join(": ");
    }).join("; ");
  }
  if (detail && typeof detail === "object") return detail.message || JSON.stringify(detail);
  return "";
}
async function request(path, options={}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {"content-type":"application/json", ...(options.headers || {})},
  });
  const body = await response.text();
  let data;
  try { data = body ? JSON.parse(body) : {}; } catch { data = {detail: body || "Unexpected response"}; }
  if (!response.ok) throw new Error(errorMessage(data.detail) || `Request failed (${response.status})`);
  return data;
}
function showView(name) {
  document.querySelectorAll(".view").forEach(section => { section.hidden = section.id !== `view-${name}`; });
  document.querySelectorAll(".tab").forEach(button => button.classList.toggle("active", button.dataset.view === name));
  if (name === "activity") loadActivity().catch(error => notify(error.message, true));
}
function roomName(uid) { return `${areas[uid[4]] || "Zone"} · ${uid.replace("RTU-", "")}`; }
function stageName(mode) { return stages[mode] || mode || "Unknown"; }
function scenarioTitle(key) { return scenarios[key]?.title || key || "—"; }

async function loadConfiguration() {
  [scenarios, buildingConfiguration] = await Promise.all([request("/scenarios"), request("/building/configuration")]);
  const options = Object.entries(scenarios).map(([key, item]) => `<option value="${esc(key)}">${esc(item.title || key)}</option>`).join("");
  $("#scenario-select").innerHTML = options;
  $("#fault-unit").innerHTML = units.map(uid => `<option value="${uid}">${uid}</option>`).join("");
  $("#override-unit").innerHTML = units.map(uid => `<option value="${uid}">${uid}</option>`).join("");
  updateOverrideModes();
  loadPriorPackets().catch(error => notify(error.message, true));
}
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const [nextState, nextActions] = await Promise.all([
      request("/simulation/state"), request("/simulation/actions?limit=48"),
    ]);
    state = nextState;
    actions = nextActions;
    connection(state.agent_ready, state.agent_ready ? "Agents connected" : "Waiting for agents");
    render();
    if (experimentId) await pollExperiment();
  } catch (error) {
    connection(false, error.message);
    $("#step").disabled = true;
    $("#run-experiment").disabled = true;
  } finally {
    refreshing = false;
  }
}
function render() {
  if (!state) return;
  if (!state.units[selectedRoom]) selectedRoom = units.find(uid => state.units[uid]) || units[0];
  $("#sim-time").textContent = `${Math.round(state.time_s / 60)} min · ${state.running ? "Running" : "Paused"}`;
  $("#agent-status").textContent = state.agent_ready ? "Ready" : "Offline";
  $("#agent-count").textContent = state.agent_ready ? `${(state.agents || []).length} SPADE agents responding` : "Waiting for the SPADE runtime";
  $("#power").textContent = `${Number(state.power_kw || 0).toFixed(1)} / ${Number(state.power_limit_kw).toFixed(1)} kW`;
  $("#energy").textContent = `${Number(state.energy_kwh || 0).toFixed(2)} kWh`;
  $("#scenario-select").value = Object.keys(scenarios).find(key => scenarioTitle(key) === state.scenario) || $("#scenario-select").value;
  $("#step").disabled = !state.agent_ready || state.running || state.experiment_running;
  $("#reset-run").disabled = Boolean(state.experiment_running);
  $("#toggle-run").disabled = !state.agent_ready || state.experiment_running;
  $("#toggle-run").textContent = state.running ? "Pause simulation" : "Run automatically";
  $("#run-experiment").disabled = !state.agent_ready || state.experiment_running;
  renderRooms();
  renderRoomDetail();
  renderDecision();
  renderExperimentDescription();
}
function renderRooms() {
  $("#rooms").innerHTML = units.map(uid => {
    const unit = state.units[uid];
    const zone = state.zones[unit.zone_id];
    const temp = Number(zone.temperature_f);
    const reading = unit.reading;
    const outside = Math.max(reading.heatSetpoint - temp, temp - reading.coolSetpoint, 0);
    return `<button class="room-card panel ${uid === selectedRoom ? "selected" : ""}" data-room="${uid}">
      <span class="room-title">${esc(roomName(uid))}</span><strong>${temp.toFixed(1)}°F</strong>
      <span>${esc(stageName(unit.actual_mode))}</span><small>${outside ? `${outside.toFixed(1)}°F outside target` : "Inside target range"}</small>
    </button>`;
  }).join("");
}
function renderRoomDetail() {
  const unit = state.units[selectedRoom];
  if (!unit) return;
  const zone = state.zones[unit.zone_id];
  const reading = unit.reading;
  $("#room-detail").innerHTML = `<p class="eyebrow">LIVE ROOM READING</p><h2>${esc(roomName(selectedRoom))}</h2>
    <div class="reading-grid"><div><span>Temperature</span><b>${Number(zone.temperature_f).toFixed(1)}°F</b></div>
    <div><span>Target range</span><b>${reading.heatSetpoint}–${reading.coolSetpoint}°F</b></div>
    <div><span>Occupancy</span><b>${zone.occupancy}</b></div><div><span>Equipment</span><b>${esc(stageName(unit.actual_mode))}</b></div></div>
    <p class="subtle">Observed mode ${esc(reading.mode)} · Supply ${Number(reading.supplyTemp).toFixed(1)}°F · ${unit.available ? "Unit online" : "Unit offline"}</p>`;
  renderHistory();
}
function renderHistory() {
  const rows = [...actions].reverse().filter(action => action.snapshot?.units?.[selectedRoom]);
  const host = $("#history");
  if (rows.length < 2) { host.innerHTML = "<p>Advance at least two intervals to see the temperature trend.</p>"; return; }
  const values = rows.map(action => action.snapshot.zones[action.snapshot.units[selectedRoom].zone_id].temperature_f);
  const low = Math.min(...values) - 1, high = Math.max(...values) + 1;
  const range = Math.max(high - low, 1);
  const points = values.map((value, index) => `${index / (values.length - 1) * 100},${110 - (value - low) / range * 95}`).join(" ");
  host.innerHTML = `<svg viewBox="0 0 100 120" preserveAspectRatio="none" role="img" aria-label="Temperature trend for ${esc(selectedRoom)}"><polyline points="${points}" fill="none" stroke="#176e60" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
}
function renderDecision() {
  const latest = actions.find(action => action.snapshot?.units?.[selectedRoom]);
  if (!latest) {
    $("#decision").innerHTML = "<p class='eyebrow'>LAST AGENT DECISION</p><h2>Advance an interval to see the MAS work</h2><p>Unit agents read their rooms, request equipment stages, and coordinate against the shared power limit.</p>";
    return;
  }
  const d = latest.decisions?.[selectedRoom] || {};
  $("#decision").innerHTML = `<p class="eyebrow">LAST FIVE-MINUTE DECISION · STEP ${latest.simulationStep}</p>
    <h2>${esc(selectedRoom)} · ${esc(roomName(selectedRoom))}</h2>
    <p><b>Observed</b> ${d.observed_f == null ? "—" : `${Number(d.observed_f).toFixed(1)}°F`} <span class="arrow">→</span>
    <b>Unit requested</b> ${esc(stageName(latest.requested?.[selectedRoom]))} <span class="arrow">→</span>
    <b>Equipment applied</b> ${esc(stageName(latest.modes?.[selectedRoom]))}</p><p>${esc(d.reason || "No decision explanation was recorded.")}</p>
    <p class="subtle">Controller: ${esc(latest.controller || "MAS")} · Outcome: ${esc(latest.outcome || "committed")}</p>`;
}
function renderExperimentDescription() {
  const key = $("#experiment-scenario").value;
  const text = {
    butterfly:"Run matched building trials and perturb only B1 to see whether a small room change alters another unit’s allocation.",
    emergence:"Compare negotiation, no negotiation, and fixed priority under the same shared electrical budget.",
    cooling_failure:"Degrade a cooling unit and observe how the diagnostic agent detects the fault over repeated telemetry.",
    heating_failure:"Degrade a heating unit and observe how the diagnostic agent detects the fault over repeated telemetry.",
  }[key];
  if (key !== lastExperimentScenario) {
    $("#experiment-steps").value = ({butterfly:20, emergence:48, cooling_failure:12, heating_failure:12})[key] || 20;
    $("#experiment-cap").value = key.endsWith("failure") ? "17" : "11";
    lastExperimentScenario = key;
  }
  $("#experiment-description").textContent = text;
  $("#experiment-trials").textContent = `${experimentTrials[key]} trials · each trial has ${$("#experiment-steps").value} five-minute intervals. The experiment temporarily pauses the live building.`;
  $("#perturbation-field").hidden = key !== "butterfly";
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
    const trials = Object.entries(report.trials || {}).map(([key, trial]) => {
      const metrics = trial.metrics || {};
      return `<tr><td>${esc(key)}</td><td>${esc(metrics.energy_kwh == null ? "—" : `${Number(metrics.energy_kwh).toFixed(2)} kWh`)}</td><td>${esc(metrics.capacity_violations ?? "—")}</td><td>${esc(metrics.agreements ?? "—")}</td></tr>`;
    }).join("");
    host.innerHTML = `<div class="report"><p class="eyebrow">LIVE RESULT · ${esc(experimentNames[report.scenario] || report.scenario)}</p><p>${esc(report.interpretation || "Completed successfully.")}</p><p class="subtle">${Number(report.steps) * 5} simulated minutes per trial · run ${esc(report.experimentId)}</p><div class="table-wrap"><table><thead><tr><th>Trial</th><th>Energy</th><th>Capacity violations</th><th>Agreements</th></tr></thead><tbody>${trials}</tbody></table></div><details><summary>Raw experiment report</summary><pre>${esc(JSON.stringify(report, null, 2))}</pre></details></div>`;
    clearExperiment();
  }
}
function clearExperiment() { experimentId = null; sessionStorage.removeItem("hvac-experiment-id"); }
function updateOverrideModes() {
  const uid = $("#override-unit").value || selectedRoom;
  const unit = (buildingConfiguration.equipment || []).find(item => item.unit_id === uid);
  const supported = (unit?.stages || []).filter(stage => stage.supported).map(stage => stage.name);
  const values = [...new Set(["OFF", ...supported])];
  $("#override-mode").innerHTML = values.map(mode => `<option value="${esc(mode)}">${esc(stageName(mode))}</option>`).join("");
  if (state?.units?.[uid]) $("#override-mode").value = state.units[uid].reading.mode;
  if (state?.units?.[uid]) $("#override-temp").value = state.units[uid].reading.avgTemp;
}
async function loadPriorPackets() {
  const uid = $("#override-unit").value || selectedRoom;
  const rows = await request(`/telemetry?unit=${encodeURIComponent(uid)}&limit=12`);
  $("#prior-packet").innerHTML = rows.length
    ? rows.map(row => `<option value="${esc(row.packetId)}">Step ${esc(row.simulationStep)} · ${esc(row.source)} · ${Number(row.data.avgTemp).toFixed(1)}°F</option>`).join("")
    : `<option value="">No packets saved for this unit yet</option>`;
}
async function pollExperiment() {
  if (!experimentId) return;
  try { renderExperimentReport(await request(`/experiments/${encodeURIComponent(experimentId)}`)); }
  catch (error) { $("#experiment-progress").hidden = true; $("#experiment-result").innerHTML = `<p class="error-text">${esc(error.message)}</p>`; clearExperiment(); }
}
async function loadActivity() {
  const [messages, events] = await Promise.all([request("/agents/messages?limit=120"), request("/events?limit=120")]);
  $("#messages").innerHTML = messages.length ? messages.map(m => `<tr><td>${esc(m.simulationStep)}</td><td>${esc(m.sender)}</td><td>${esc(m.receiver)}</td><td>${esc(m.protocol || m.ontology || "—")}</td><td class="payload">${esc(m.performative || m.content || m.message || "—")}</td></tr>`).join("") : `<tr><td colspan="5">No messages recorded yet. Advance the simulation to create agent activity.</td></tr>`;
  $("#events").innerHTML = events.length ? events.map(e => `<tr><td>${esc(e.simulationStep)}</td><td>${esc(e.unitId || "—")}</td><td>${esc(e.kind)}</td><td>${esc(e.status)}</td></tr>`).join("") : `<tr><td colspan="4">No events recorded for this run yet.</td></tr>`;
}
async function startScenario() {
  const key = $("#scenario-select").value;
  await request("/simulation/reset", {method:"POST", body:JSON.stringify({scenario:key})});
  actions = [];
  notify(`Started ${scenarioTitle(key)}.`);
  await refresh();
}
async function toggleRun() {
  const endpoint = state?.running ? "/simulation/pause" : "/simulation/resume";
  await request(endpoint, {method:"POST", body:"{}"});
  await refresh();
}
async function launchExperiment() {
  const scenario = $("#experiment-scenario").value;
  const fields = [$("#experiment-steps"), $("#experiment-cap")];
  if (scenario === "butterfly") fields.push($("#experiment-perturbation"));
  const invalid = fields.find(field => !field.checkValidity());
  if (invalid) { invalid.reportValidity(); return; }
  const payload = {scenario, steps:Number($("#experiment-steps").value), power_limit_kw:Number($("#experiment-cap").value)};
  if (scenario === "butterfly") payload.perturbation_f = Number($("#experiment-perturbation").value);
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
$("#step").addEventListener("click", async () => {
  $("#step").disabled = true;
  try { await request("/simulation/step", {method:"POST", body:"{}"}); await refresh(); }
  catch (error) { notify(error.message, true); }
  finally { if (state) render(); }
});
$("#reset-run").addEventListener("click", () => startScenario().catch(error => notify(error.message, true)));
$("#toggle-run").addEventListener("click", () => toggleRun().catch(error => notify(error.message, true)));
$("#experiment-scenario").addEventListener("change", renderExperimentDescription);
$("#experiment-steps").addEventListener("input", renderExperimentDescription);
$("#run-experiment").addEventListener("click", () => launchExperiment().catch(error => notify(error.message, true)));
$("#refresh-activity").addEventListener("click", () => loadActivity().catch(error => notify(error.message, true)));
$("#override-unit").addEventListener("change", () => { updateOverrideModes(); loadPriorPackets().catch(error => notify(error.message, true)); });
$("#override-form").addEventListener("submit", async event => {
  event.preventDefault();
  const uid = $("#override-unit").value;
  const original = state?.units?.[uid]?.reading;
  if (!original) { notify("Wait for the live building state to load first.", true); return; }
  const fields = {};
  const temperature = Number($("#override-temp").value);
  const mode = $("#override-mode").value;
  if (temperature !== original.avgTemp) fields.avgTemp = temperature;
  if (mode !== original.mode) fields.mode = mode;
  try {
    const result = await request("/telemetry/inject", {method:"POST", body:JSON.stringify({unit_id:uid, fields, repeats:Number($("#override-repeats").value)})});
    notify(`Observation edit queued for step ${result.simulationStep}.`);
  } catch (error) { notify(error.message, true); }
});
$("#replay-packet").addEventListener("click", async () => {
  const packetId = $("#prior-packet").value;
  if (!packetId) { notify("Select a saved packet to replay.", true); return; }
  try { const result = await request("/telemetry/replay", {method:"POST", body:JSON.stringify({packet_id:packetId})}); notify(`Packet replay queued for step ${result.simulationStep}.`); }
  catch (error) { notify(error.message, true); }
});
$("#fault-kind").addEventListener("change", () => { $("#fault-magnitude").disabled = !["cooling_degradation","heating_degradation","room_sensor_bias","supply_sensor_bias"].includes($("#fault-kind").value); });
$("#fault-form").addEventListener("submit", async event => {
  event.preventDefault();
  const kind = $("#fault-kind").value;
  const body = {unit_id:$("#fault-unit").value, kind};
  if (["cooling_degradation","heating_degradation","room_sensor_bias","supply_sensor_bias"].includes(kind)) body.magnitude = Number($("#fault-magnitude").value);
  try { const result = await request("/faults/inject", {method:"POST", body:JSON.stringify(body)}); notify(`Fault scheduled for step ${result.simulationStep}.`); }
  catch (error) { notify(error.message, true); }
});
$("#environment-form").addEventListener("submit", async event => {
  event.preventDefault();
  const body = {};
  const cap = $("#env-cap").value;
  const outdoor = $("#env-outdoor").value;
  if (cap) body.power_limit_kw = Number(cap);
  if (outdoor) body.outdoor_f = Number(outdoor);
  if (!Object.keys(body).length) { notify("Enter a power budget or outdoor temperature.", true); return; }
  try { const result = await request("/environment/change", {method:"POST", body:JSON.stringify(body)}); notify(`Building change scheduled for step ${result.simulationStep}.`); }
  catch (error) { notify(error.message, true); }
});
$("#download-export").addEventListener("click", async () => {
  try { const data = await request("/simulation/export"); download(`hvac-run-${data.runId}.json`, data); }
  catch (error) { notify(error.message, true); }
});

renderExperimentDescription();
loadConfiguration().then(async () => { await refresh(); updateOverrideModes(); }).catch(error => connection(false, error.message));
setInterval(refresh, 3000);
