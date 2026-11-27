const commands={observe:"Shares a sensor observation","area-observe":"Shares area observations","area-assess":"Assesses area demand",diagnosis:"Shares a diagnostic finding",reserve:"Requests a power reservation",committed:"Acknowledges an equipment action","cancel-offer":"Withdraws an offer","commit-swap-batch":"Validates combined concessions",weather:"Shares weather and forecast",diagnose:"Checks equipment and comfort",offer:"Proposes a concession",propose:"Proposes an operating change",counter:"Proposes revised terms",accept:"Accepts terms",reject:"Rejects terms","commit-swap":"Validates a power swap",finalize:"Finalizes the allocation"};
const readable=value=>String(value??"").replaceAll("_"," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/\b\w/g,c=>c.toUpperCase());
export function describeMessage(message){
 const payload=message?.payload&&typeof message.payload==="object"?message.payload:{};
 const command=message?.command||message?.performative||"message";
 const outcome=message.performative==="counter-propose"||payload.counter?"Counterproposal":message.performative==="reject-proposal"?"Proposal rejected":null;
 const facts=[];for(const key of ["mode","requestedMode","approvedStage","powerKw","shortageKw","occupancy","zoneId","reason"])if(payload[key]!=null)facts.push(`${readable(key)}: ${payload[key]}`);
 return [outcome||commands[command]||readable(command),...facts].join(" · ");
}
export function groupMessages(messages=[]){
 const groups=new Map(),rank={sent:0,received:1,processed:2,failed:3};
 for(const message of messages){const id=message.messageId||message.traceId?.replace(/:(sent|received|processed|failed)$/,"")||`${message.simulationStep}:${message.sender}:${message.receiver}:${message.command}:${groups.size}`;
  const group=groups.get(id)||{...message,messageId:id,delivery:[],records:[]};
  group.records.push(message);if(!group.delivery.includes(message.status))group.delivery.push(message.status);
  if((rank[message.status]??0)>=(rank[group.status]??0))Object.assign(group,message);
  groups.set(id,group);
 }
 return [...groups.values()].map(group=>({...group,delivery:group.delivery.sort((a,b)=>(rank[a]??0)-(rank[b]??0))}));
}
export function conversationKey(row){return row.conversationId||row.negotiationId||`step-${row.step}`;}
export function negotiationRows(messages=[],events=[],actions=[]){
 const rows=[];
 for(const message of groupMessages(messages)){
  if(message.protocol!=="hvac-bargaining"&&!String(message.command||"").includes("negotiat"))continue;
  rows.push({step:message.simulationStep,type:"Message",conversationId:message.conversationId,negotiationId:message.negotiationId||message.payload?.negotiationId,status:message.status||"sent",delivery:message.delivery,
   summary:`${message.sender||"Agent"} → ${message.receiver||"Agent"}: ${describeMessage(message)}`});
 }
 for(const event of events){if(!String(event.kind||"").includes("NEGOTIATION"))continue;
  const action=actions.find(a=>a.simulationStep===event.simulationStep);
  rows.push({step:event.simulationStep,type:"Outcome",conversationId:event.conversationId,negotiationId:event.negotiationId,status:event.status||"recorded",
   summary:[event.reason,event.terms?Object.entries(event.terms).map(([k,v])=>`${readable(k)}: ${typeof v==="object"?JSON.stringify(v):v}`).join(" · "):event.kind,
    action?`Equipment execution: ${action.outcome}; ${Number(action.power_kw).toFixed(2)} / ${Number(action.limit_kw).toFixed(2)} kW (step ${action.simulationStep}).`:"Equipment execution has not been loaded for this step."].filter(Boolean).join(" · ")});
 }
 return rows.sort((a,b)=>Number(a.step||0)-Number(b.step||0));
}
