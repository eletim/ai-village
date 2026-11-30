import {agentControls} from './agent-lifecycle.mjs';
// A terminated Agent still needs fresh tab/process verification before deletion,
// but replaying the stop state transition is invalid and adds no evidence.
export const needsStopIntent=a=>a.agentModel?.intent!=='stop'&&agentControls(a).state!=='terminated';
