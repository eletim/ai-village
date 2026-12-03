import {agentControls} from './agent-lifecycle.mjs';
import {conversationControl} from './conversation-status.mjs';
// Public read boundary: derive from the original Agent, then detach all values.
// This DTO preserves display decisions but never currentExecution capabilities.
// Operations must load the original Agent and obtain fresh transport/native proof.
export function publicAgentState(agent){
 return structuredClone({...agentControls(agent),
  ...(agent?.location==='mayor'&&agent.projectId?{conversationControl:conversationControl(agent)}:{}),
  lastCheckedAt:agent?.lastCheckedAt,runtime:agent?.runtime,executionObservation:agent?.executionObservation});
}
