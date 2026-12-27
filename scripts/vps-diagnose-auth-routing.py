import json, subprocess
p = subprocess.run(['docker','exec','supabase-caddy','wget','-qO-','http://127.0.0.1:2019/config/apps/http/servers'], capture_output=True, text=True, check=True)
config = json.loads(p.stdout)
flags = dict(authorization_match=False, apikey_match=False, authorization_rewrite=False, unauthorized_response=False, external_auth=False)
def walk(node):
    if isinstance(node,dict):
        for match in node.get('match',[]) if isinstance(node.get('match',[]),list) else []:
            names = [str(k).lower() for k in match.get('header',{})]
            flags['authorization_match'] |= 'authorization' in names
            flags['apikey_match'] |= 'apikey' in names
        headers=node.get('headers',{}).get('request',{}) if isinstance(node.get('headers',{}),dict) else {}
        for op in ('set','add','delete','replace'):
            values=headers.get(op,{})
            if isinstance(values,(dict,list)):
                flags['authorization_rewrite'] |= any(str(k).lower()=='authorization' for k in values)
        flags['unauthorized_response'] |= str(node.get('status_code',''))=='401'
        flags['external_auth'] |= node.get('handler') in ('authentication','jwt','authenticator')
        for value in node.values(): walk(value)
    elif isinstance(node,list):
        for value in node: walk(value)
walk(config)
for key,value in flags.items(): print(key+'='+str(value))
# Probe authentication only: nonexistent subject, zero rows, 60-second lifetime.
# Credentials and response bodies never leave this process.
import base64, hashlib, hmac, time, urllib.request, urllib.error
containers=json.loads(subprocess.run(['docker','inspect']+subprocess.run(['docker','ps','-q'],capture_output=True,text=True,check=True).stdout.split(),capture_output=True,text=True,check=True).stdout)
auth=next(c for c in containers if any(e.startswith('GOTRUE_JWT_SECRET=') for e in c['Config'].get('Env',[])))
env=dict(e.split('=',1) for e in auth['Config']['Env'] if '=' in e)
rest=next(c for c in containers if any(e.startswith('PGRST_JWT_SECRET=') for e in c['Config'].get('Env',[])))
rest_ip=next(n['IPAddress'] for n in rest['NetworkSettings']['Networks'].values() if n.get('IPAddress'))
def encode(v): return base64.urlsafe_b64encode(json.dumps(v,separators=(',',':')).encode()).rstrip(b'=')
now=int(time.time())
payload={'role':'authenticated','aud':'authenticated','sub':'00000000-0000-0000-0000-000000000000','iat':now,'exp':now+60,'iss':env.get('API_EXTERNAL_URL','https://api.vizium-space.ru')+'/auth/v1'}
unsigned=encode({'alg':'HS256','typ':'JWT'})+b'.'+encode(payload)
token=(unsigned+b'.'+base64.urlsafe_b64encode(hmac.new(env['GOTRUE_JWT_SECRET'].encode(),unsigned,hashlib.sha256).digest()).rstrip(b'=')).decode()
from pathlib import Path
import re
key=subprocess.run(['python3',str(Path(__file__).with_name('vps-frontend-anon-key.py'))],capture_output=True,text=True,check=True).stdout.strip()
for label,url in [('direct','http://'+rest_ip+':3000/profiles?select=id&limit=0'),('gateway','https://api.vizium-space.ru/rest/v1/profiles?select=id&limit=0')]:
    req=urllib.request.Request(url,headers={'apikey':key,'Authorization':'Bearer '+token})
    try:
        with urllib.request.urlopen(req,timeout=15) as response: print(label+'_http='+str(response.status))
    except urllib.error.HTTPError as error:
        print(label+'_http='+str(error.code))
        body=error.read()
        try: code=json.loads(body).get('code','')
        except Exception: code=''
        print(label+'_postgres_error='+str(bool(re.fullmatch(r'(?:PGRST[0-9]+|[0-9]{5})',str(code)))))

        raise SystemExit(label+' authentication probe failed')

assets=Path(__file__).resolve().parent.parent/'dist'/'assets'
if not any(key in asset.read_text() for asset in assets.glob('index-*.js')): raise SystemExit('Built frontend does not contain the configured anonymous key')
print('built_frontend_key_verified')
