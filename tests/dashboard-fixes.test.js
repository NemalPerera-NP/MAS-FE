import test from "node:test";
import assert from "node:assert/strict";
import {groupMessages,negotiationRows,conversationKey} from "../src/components/agent-message.js";
import {supportingEvidence} from "../src/components/evidence-links.js";
import {temperatureHistoryMarkup} from "../src/components/time-series.js";
import {agentDirectoryMarkup} from "../src/components/agent-directory.js";
const esc=x=>String(x??"").replaceAll("<","&lt;");
test("delivery lifecycle is one logical message with inspectable records",()=>{
 const rows=groupMessages(["processed","sent","received"].map(status=>({messageId:"m",traceId:`m:${status}`,status,command:"observe"})));
 assert.equal(rows.length,1);assert.equal(rows[0].status,"processed");assert.equal(rows[0].records.length,3);
 assert.deepEqual(rows[0].delivery,["sent","received","processed"]);
});
test("canonical processed trace evidence retains its lifecycle suffix",()=>{
 const evidence=[{evidenceId:"message:m:processed",sourceId:"m:processed"},{evidenceId:"message:m:sent",sourceId:"m:sent"}];
 assert.deepEqual(supportingEvidence(evidence,{supportingEvidenceIds:["message:m:processed"]}),[evidence[0]]);
});
test("negotiation terminal event shares the recorded full conversation",()=>{
 const rows=negotiationRows([{protocol:"hvac-bargaining",messageId:"m",status:"processed",conversationId:"job:n",simulationStep:3}],
 [{kind:"NEGOTIATION",negotiationId:"n",conversationId:"job:n",simulationStep:3,status:"FAILED"}]);
 assert.equal(conversationKey(rows[0]),conversationKey(rows[1]));
});
test("room history excludes another room's intervention and negotiation",()=>{
 const actions=[0,1].map(i=>({simulationStep:i,power_kw:2,limit_kw:3,modes:{U:"FAN"},interval_zone_context:{Z:{occupancy:7}},snapshot:{time_s:(i+1)*300,units:{U:{zone_id:"Z"}},zones:{Z:{temperature_f:72,occupancy:0,effective_cool_setpoint_f:73,effective_heat_setpoint_f:68}}}}));
 const html=temperatureHistoryMarkup(actions,"U",[{status:"APPLIED",target:["OTHER"],appliedStep:0}],esc,{},[{kind:"NEGOTIATION",simulationStep:0,terms:{requester:"OTHER",donor:"ELSE"}}]);
 assert.doesNotMatch(html,/Intervention applied at step|NEGOTIATION recorded/);
 assert.match(html,/<td>7<\/td>/);
});
test("agent directory explains configured roles and supported routes",()=>{
 const html=agentDirectoryMarkup({note:"Supported routes",agents:[{id:"a",name:"Room A",role:"Unit",purpose:"Protect comfort",connected:true},{id:"p",name:"Power",role:"Power",purpose:"Share electricity"}],links:[{source:"a",target:"p",kind:"swap validation"}]},esc,"a");
 assert.match(html,/Protect comfort/);assert.match(html,/Connections for Room A/);assert.match(html,/swap validation/);
});
