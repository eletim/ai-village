# Diagnostic command: prints availability/version only, never environment or secrets.
import json,shutil,subprocess,os,sys,urllib.request,urllib.error,socket
result={}
for name in ['node',sys.argv[3]]:
 path=shutil.which(name)
 result[name]={'available':bool(path)}
 if path:
  try:
   r=subprocess.run([path,'--version'],capture_output=True,text=True,timeout=2)
   result[name]['versionAvailable']=r.returncode==0
  except Exception:
   result[name]['versionAvailable']=False
# CLI availability and server capabilities are separate facts. Some supported
# PurpleMux CLIs have no --version command; never infer incompatibility from it.
pmux=sys.argv[4] if len(sys.argv)>4 else 'purplemux'
path=shutil.which(pmux)
result['purplemux']={'available':bool(path)}
result['cliReadable']=os.access(sys.argv[1],os.R_OK)
# No credentials, no redirects. A 401/403 proves HTTP reachability, not CLI auth.
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
try:
 response=urllib.request.build_opener(NoRedirect).open(sys.argv[2].rstrip('/')+'/api/direct/rules?phase=work',timeout=2)
 result['network']={'reachable':True,'httpStatus':response.status};response.close()
except urllib.error.HTTPError as e:result['network']={'reachable':True,'httpStatus':e.code}
except urllib.error.URLError as e:result['network']={'reachable':False,'reason':'dns' if isinstance(e.reason,socket.gaierror) else 'connection-or-timeout'}
except Exception:result['network']={'reachable':False,'reason':'unavailable'}
print(json.dumps(result))
