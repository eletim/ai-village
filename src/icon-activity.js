// Presentation only. The server derives continuation from execution evidence
// before lean transports remove request graphs. Historical labels are not proof.
export function iconActivity(agent,state){
 if(['busy','running'].includes(state))return 'running';
 if(!['idle','completed','reply_wait'].includes(state))return '';
 return agent.ongoingWork===true?'ongoing':'idle';
}
