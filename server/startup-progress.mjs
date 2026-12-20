// A presentation fact only: never grants send/queue or rewrites receipt history.
export const STARTUP_DISPLAY_WINDOW_MS=120000;
export function verifiedStartup(a,r,e,status,snapshot,now=Date.now()){
 const l=r?.initialLaunch,age=now-Date.parse(r?.dispatchAttemptedAt);
 return !!(l&&r.runModel?.state.kind==='sent'&&!r.runModel.facts.some(f=>f.type==='input')&&age>=0&&age<STARTUP_DISPLAY_WINDOW_MS&&
  !a.setupRequired&&!status?.permissionRequest&&!['needs-input','waiting-for-input','waiting-for-permission'].includes(status?.cliState)&&status?.alive&&snapshot?.turns?.length===0&&
  !snapshot?.incompleteTail&&!snapshot?.more&&(!a.inputEnvelope?.sessionId||!status.agentSessionId||a.inputEnvelope.sessionId===status.agentSessionId)&&
  e?.state==='started'&&e.processMatches&&e.receipt&&
  ['operationId','workspaceId','tabId','runId','contractHash'].every(k=>e[k]===l[k])&&e.bodyHash===r.inputCorrelation?.digest&&
  e.receipt.workspaceId===a.workspaceId&&e.receipt.tabId===a.tabId&&e.receipt.sessionName===a.sessionName);
}
