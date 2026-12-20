// Legacy helpers for already-dispatched runs and historical fixtures only.
// New sends use full-input fingerprints below and append no correlation token.
export const runMarker=id=>'ai-village-run-'+id;
export const markerContext=id=>'\n<ai-village-input>'+runMarker(id)+'</ai-village-input>';
// Versioned fingerprints cover the entire delivered input, including the useful
// request runId. They are stored only in the village, never appended to the prompt.
import {createHash} from 'node:crypto';
const digest=text=>createHash('sha256').update(text).digest('hex');
export const inputCorrelation=(text,provider)=>({version:1,provider,digest:digest(text),...(provider==='claude'?{pastedDigest:digest(text.replaceAll('<pasted_content>','<\\pasted_content>'))}:{})});
export function matchesRunInput(run,input){
 if(typeof input.text!=='string')return false;
 if(run.inputCorrelation){
  const key=run.inputCorrelation;
  if(key.version!==1||!key.digest)return false;
  if(digest(input.text)===key.digest)return true;
  // Claude records a whole bracketed paste in this paired wrapper. Strip only
  // that outer framing; never trim/normalize the submitted body or search prose.
  // pastedDigest is the exact, precomputed literal-tag escaping observed in Claude.
  if(key.provider!=='claude'||!['claude-user','claude-queued'].includes(input.source))return false;
  // Claude 2.1.322 also escapes the literal tag without adding outer framing.
  if(digest(input.text)===key.pastedDigest)return true;
  const wrapped=input.text.match(/^\s*<pasted_content id="([^"\n]+)">\n([\s\S]*)\n<\/pasted_content id="\1">\s*$/);
  return !!wrapped&&[key.digest,key.pastedDigest].includes(digest(wrapped[2]));
 }
 // Previously dispatched runs retain their original matching contract.
 return run.inputMarker===runMarker(run.id)&&input.text.split(/[^A-Za-z0-9-]+/).includes(run.inputMarker);
}

// PurpleMux creates these private workspace prompts before any Agent is launched.
// Its Claude launcher uses --append-system-prompt-file; Codex reads the other file
// into -c developer_instructions. Never write instructions in the user's cwd.
export const installInstructionsScript=`import os,sys,json,re,hashlib
from pathlib import Path
ws,provider,*tail=sys.argv[1:]
body=tail[-1]
if tail[:-1] not in ([],['repair-unused']):raise ValueError('install mode')
repair=tail[:-1]==['repair-unused']
if not re.fullmatch(r'ws-[A-Za-z0-9_-]+',ws) or provider not in ('claude','codex'):raise ValueError('workspace/provider')
root=Path.home()/'.purplemux'/'workspaces'/ws
p=root/(provider+'-prompt.md')
if root.is_symlink() or p.is_symlink() or not p.is_file():raise ValueError('workspace prompt missing')
original=p.read_text()
if '# purplemux context' not in original:raise ValueError('unsupported workspace prompt')
if '<ai-village-instructions' in original:
 if not repair:raise ValueError('existing startup contract: fresh workspace required')
 blocks=list(re.finditer(r'<ai-village-instructions version="[12345]">.*?</ai-village-instructions>',original,re.S))
 if len(blocks)!=1 or original.count('<ai-village-instructions')!=1:raise ValueError('ambiguous startup contract')
 m=blocks[0]
 original=original[:m.start()]+original[m.end():]
p.write_text(original+'\\n\\n'+body)
print(json.dumps({'installed':True,'hash':hashlib.sha256(body.encode()).hexdigest()}))
`;

// Read only: reinstalling a missing file cannot restore instructions in an
// already running/resumed CLI. Match the installed bytes, not today's rules.
export const verifyInstructionsScript=`import sys,json,re,hashlib
from pathlib import Path
ws,provider,expected=sys.argv[1:]
if not re.fullmatch(r'ws-[A-Za-z0-9_-]+',ws) or provider not in ('claude','codex') or not re.fullmatch(r'[a-f0-9]{64}',expected):raise ValueError('invalid instruction identity')
root=Path.home()/'.purplemux'/'workspaces'/ws
p=root/(provider+'-prompt.md')
if root.is_symlink() or p.is_symlink() or not p.is_file():raise ValueError('workspace prompt unavailable')
body=p.read_bytes()
blocks=re.findall(rb'<ai-village-instructions version="[12345]">.*?</ai-village-instructions>',body,re.S)
print(json.dumps({'verified':len(blocks)==1 and body.count(b'<ai-village-instructions')==1 and hashlib.sha256(blocks[0]).hexdigest()==expected,'instructionsHash':hashlib.sha256(body).hexdigest()}))
`;

// New workshops use contract 4; existing 2/3 sessions keep their installed contract.
// Only delegated, non-leader work receives the ordinary-response dispatch contract.
export const installContract=()=>5;
export const startupContract=a=>a?.inputEnvelope?.mode==='startup-v2'&&[3,4,5].includes(a.inputEnvelope.contract)?a.inputEnvelope.contract:2;

