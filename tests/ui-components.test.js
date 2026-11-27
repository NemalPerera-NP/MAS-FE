import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {describeMessage, negotiationRows} from "../src/components/agent-message.js";
import {featureMonitorMarkup} from "../src/components/mas-feature-monitor.js";
import {interventionTableMarkup} from "../src/components/intervention-table.js";
import {temperatureHistoryMarkup, comparativeMetricsMarkup, disturbanceChartMarkup, stageHeatmapMarkup} from "../src/components/time-series.js";

const esc=value=>String(value??"").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");

test("dashboard event handlers reference IDs present in the page",()=>{
  const html=readFileSync(new URL("../src/index.html",import.meta.url),"utf8");
  const app=readFileSync(new URL("../src/app.js",import.meta.url),"utf8");
  const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]));
  const duplicates=[...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]).filter((id,index,all)=>all.indexOf(id)!==index);
  assert.deepEqual(duplicates,[]);
  const selectors=[...app.matchAll(/\$\("#([\w-]+)"\)/g)].map(match=>match[1]);
  for(const id of new Set(selectors))assert.ok(ids.has(id),`Missing DOM control #${id}`);
});

test("negotiation view explains requests and terminal outcomes",()=>{
  assert.match(describeMessage({command:"request_power",payload:{mode:"COOL2",shortageKw:1.2}}),/COOL2.*Shortage Kw: 1.2/);
  const rows=negotiationRows([{protocol:"hvac-bargaining",command:"propose",sender:"RTU-A",receiver:"RTU-B",simulationStep:2,payload:{mode:"FAN"}}],[{kind:"NEGOTIATION",status:"COMPLETED",simulationStep:2,terms:{donor:"RTU-A"}}]);
  assert.equal(rows.length,2);assert.match(rows[1].status,/COMPLETED/);
});
test("feature cards expose selection and evidence status accessibly",()=>{
  const markup=featureMonitorMarkup([{feature:"negotiation",status:"IN_PROGRESS"}],esc,"negotiation");
  assert.match(markup,/aria-pressed="true"/);assert.match(markup,/IN_PROGRESS/);
});
test("intervention table shows applied and rejected outcome details",()=>{
  const markup=interventionTableMarkup([{kind:"fault",target:"RTU-B1",status:"REJECTED",requestedStep:3,appliedStep:3,outcome:"unknown stage"}],esc);
  assert.match(markup,/REJECTED/);assert.match(markup,/unknown stage/);
});
test("room history includes targets, occupancy, stage, demand, and intervention time",()=>{
  const actions=[0,1,2].map(step=>({simulationStep:step,modes:{U:"COOL1"},requested:{U:"COOL2"},power_kw:2,limit_kw:3,
    snapshot:{time_s:(step+1)*300,units:{U:{zone_id:"Z",reading:{coolSetpoint:72,heatSetpoint:68}}},zones:{Z:{temperature_f:75-step,occupancy:2+step,design_occupancy:4,effective_heat_setpoint_f:68,effective_cool_setpoint_f:72}}}}));
  const html=temperatureHistoryMarkup(actions,"U",[{status:"APPLIED",appliedStep:1,target:["Z"]}],esc,{equipment:[{unit_id:"U",stages:[{name:"COOL2",electrical_power_kw:2.5}]}]},[{unitId:"U",kind:"NEGOTIATION",simulationStep:1}]);
  for(const text of ["effective comfort targets","Occupancy","Equipment stage","requested stage demand","intervention applied","NEGOTIATION","0:05","0:15"]) assert.match(html,new RegExp(text,"i"));
});
test("experiment visuals render metric comparisons, divergence, and collective stages",()=>{
  const report={trials:{mas:{metrics:{energy_kwh:1,occupant_weighted_discomfort_person_degree_hours:2,worst_zone_discomfort_f_degree_hours:1,longest_unmet_demand_minutes:5,justified_high_stage_service_fraction:.5,demand_standard_deviation_kw:.2,unoccupied_mechanical_conditioning_hours:0,agreements:1},actions:[{modes:{U:"COOL1"}}]}},comparisons:{mas:{trajectory:[{temperature_rms_f:.1},{temperature_rms_f:.2}],downstream_zones_affected:["D1"],supports_butterfly_effect:false}}};
  assert.match(comparativeMetricsMarkup(report,esc),/Occupied discomfort/);assert.match(disturbanceChartMarkup(report.comparisons.mas,esc),/not supported/);assert.match(stageHeatmapMarkup(report,esc),/COOL1/);
});

test("dashboard sends the evaluator key only as a request header", async (context) => {
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.example.com/simulation/state");
    assert.equal(options.headers.get("Authorization"), "Bearer evaluator-test-key");
    assert.equal(options.redirect, "error");
    return new Response(JSON.stringify({detail: "Evaluator access key required"}), {status: 401});
  });
  globalThis.window = {HVAC_API_URL: "https://api.example.com"};
  try {
    const {request, setEvaluatorKey} = await import("../src/services/api.js");
    setEvaluatorKey(" evaluator-test-key ");
    await assert.rejects(request("/simulation/state"), {status: 401});
    setEvaluatorKey("");
  } finally {
    delete globalThis.window;
  }
});

// Decisions may arrive newest-first or oldest-first; explanations must agree with time.
import {latestAction, roomComfort, buildingMarkup, decisionMarkup} from "../src/components/live-building.js";
import {timelineMarkup, negotiationsMarkup} from "../src/components/agent-timeline.js";
test("room explanations use the newest committed action regardless of response order",()=>{
  const make=step=>({simulationStep:step,snapshot:{units:{U:{zone_id:"Z"}}}});
  assert.equal(latestAction([make(1),make(3),make(2)],"U").simulationStep,3);
  assert.equal(latestAction([make(3),make(1),make(2)],"U").simulationStep,3);
  assert.equal(latestAction([],"U"),null);
});
test("comfort is measured against effective targets and unavailable readings stay unknown",()=>{
  assert.equal(roomComfort({temperature_f:76,effective_heat_setpoint_f:60,effective_cool_setpoint_f:78}).kind,"comfortable");
  assert.equal(roomComfort({temperature_f:76,effective_heat_setpoint_f:68,effective_cool_setpoint_f:70}).kind,"warm");
  assert.equal(roomComfort({}).kind,"unknown");
});
test("feature monitor never invents observed evidence for an empty run",()=>{
  const html=featureMonitorMarkup([],esc);
  assert.equal((html.match(/NOT_OBSERVED/g)||[]).length,5);
  assert.doesNotMatch(html,/status-observed/);
  assert.match(html,/Matched trials/);
});
test("negotiations keep independent recorded conversation identities",()=>{
  const messages=["one","two"].map(id=>({protocol:"hvac-bargaining",conversationId:id,command:"offer",simulationStep:2,payload:{}}));
  const html=negotiationsMarkup(negotiationRows(messages),esc);
  assert.match(html,/Conversation · one/);assert.match(html,/Conversation · two/);
  assert.match(html,/committed equipment action/);
});
test("causal timeline preserves sources, parents, and untrusted payload as escaped text",()=>{
  const html=timelineMarkup([{kind:"LOCAL_DECISION",simulationStep:3,sourceId:"source",summary:"<script>",parentEventIds:["observation:parent"],evidence:{reason:"<img>"}}],esc);
  assert.match(html,/observation:parent/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
});
