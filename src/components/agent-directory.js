export function agentDirectoryMarkup(topology,esc,selected=null){
 const agents=topology.agents||[], links=topology.links||[], current=agents.find(a=>a.id===selected);
 const groups={Gateway:[],Weather:[],Diagnostic:[],Power:[],Area:[],Unit:[]};agents.forEach(a=>(groups[a.role]||=[]).push(a));
 const height=Math.max(500,groups.Unit.length*76+40),positions=new Map();
 groups.Gateway.forEach(a=>positions.set(a.id,[360,height/2]));
 [...groups.Weather,...groups.Diagnostic,...groups.Power].forEach((a,i)=>positions.set(a.id,[120,90+i*(height-160)/2]));
 groups.Area.forEach((a,i)=>positions.set(a.id,[600,90+i*(height-160)/Math.max(1,groups.Area.length-1)]));
 groups.Unit.forEach((a,i)=>positions.set(a.id,[880,55+i*76]));
 const visibleLinks=links.filter(l=>selected?l.source===selected||l.target===selected:!l.kind.startsWith('peer')&&!l.kind.startsWith('diagnostic finding')&&!l.kind.startsWith('negotiated'));
 const lines=visibleLinks.map(l=>{const a=positions.get(l.source),b=positions.get(l.target);return a&&b?`<path d="M${a[0]},${a[1]} L${b[0]},${b[1]}" stroke="#abc4ce" stroke-width="2" fill="none"><title>${esc(l.kind)}</title></path>`:"";}).join('');
 const nodes=agents.map(a=>{const p=positions.get(a.id)||[120,40];return `<g><rect x="${p[0]-96}" y="${p[1]-23}" width="192" height="46" rx="8" fill="${a.id===selected?'#d8f2e9':'#f1f6fa'}" stroke="#739d9b"/><text x="${p[0]}" y="${p[1]+5}" text-anchor="middle" fill="#172b40" font-size="14">${esc(a.name)}</text></g>`;}).join('');
 return `<p class="subtle">${esc(topology.note)} Select an agent card to inspect all of its supported routes, including bargaining. A connected runtime is separate from a successful decision.</p><div class="agent-network"><svg viewBox="0 0 1000 ${height}" role="img" aria-label="Agent communication routes: shared services, gateway, area and room agents">${lines}${nodes}</svg></div>
 <div class="agent-directory">${agents.map(a=>`<button class="agent-card ${a.id===selected?'selected':''}" data-agent="${esc(a.id)}" aria-pressed="${a.id===selected}"><span class="status-pill">${a.connected?'Runtime responding':'Not connected'}</span><h3>${esc(a.name)}</h3><b>${esc(a.role)} agent</b><p>${esc(a.purpose)}</p><small>${esc(a.id)}</small><small>Last message: ${a.last_message_at?esc(new Date(a.last_message_at).toLocaleTimeString()):'No message timestamp reported'}</small></button>`).join('')}</div>
 ${current?`<article class="panel table-panel"><h3>Connections for ${esc(current.name)}</h3><ul>${links.filter(l=>l.source===selected||l.target===selected).map(l=>`<li>${esc(agents.find(a=>a.id===(l.source===selected?l.target:l.source))?.name)} · ${esc(l.kind)}</li>`).join('')}</ul><button class="secondary" data-clear-agent>Show overview</button></article>`:''}`;
}
