export function supportingEvidence(evidence,feature){
 if(!feature)return evidence;
 const ids=new Set(feature.supportingEvidenceIds||[]);
 return evidence.filter(row=>ids.has(row.evidenceId)||ids.has(row.sourceId)||ids.has(row.evidenceId?.replace(/^(message|agent-event):/,"")));
}
