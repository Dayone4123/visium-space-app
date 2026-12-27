"""SMTP transport only. Reuses Auth's exact message/code; never creates OTPs.

Private network only, authenticated STARTTLS in production. No message logging.
Fail over only before DATA or after a definite SMTP rejection, never on an
ambiguous disconnect after DATA. Secrets come from a protected environment.
"""
import asyncio, hashlib, hmac, json, os, secrets, smtplib, socket, sqlite3, ssl, time
from pathlib import Path
from email import policy
from email.parser import BytesParser
from email.utils import parseaddr
from aiosmtpd.controller import Controller
from aiosmtpd.smtp import AuthResult, LoginPassword

class DeliveryFailure(Exception):
    def __init__(self, ambiguous=False): self.ambiguous = ambiguous

def send_one(route, sender, recipient, content, deadline, test_mode=False):
    mode=route.get('mode', 'starttls'); host=route['host']; client=None; data_started=False
    if mode not in ('ssl', 'starttls') and not (test_mode and mode=='plain'):
        raise DeliveryFailure()
    def remaining():
        value=deadline-time.monotonic()
        if value<=0: raise TimeoutError()
        return min(3, value)
    def tune():
        if client and client.sock: client.sock.settimeout(remaining())
    try:
        cls=smtplib.SMTP_SSL if mode=='ssl' else smtplib.SMTP
        kwargs={'host':host,'port':int(route['port']),'timeout':remaining()}
        if mode=='ssl': kwargs['context']=ssl.create_default_context()
        client=cls(**kwargs); tune(); client.ehlo()
        if mode=='starttls':
            tune(); client.starttls(context=ssl.create_default_context()); tune(); client.ehlo()
        if route.get('username'):
            tune(); client.login(route['username'],route['password'])
        tune(); code,_=client.mail(sender)
        if code!=250: raise DeliveryFailure()
        tune(); code,_=client.rcpt(recipient)
        if code not in (250,251): raise DeliveryFailure()
        tune(); data_started=True; code,_=client.data(content)
        if code!=250: raise DeliveryFailure(False)
    except DeliveryFailure: raise
    except (OSError,smtplib.SMTPException,TimeoutError):
        raise DeliveryFailure(data_started) from None
    finally:
        if client: client.close()

def send_with_failover(routes, sender, recipient, content, test_mode=False):
    deadline=time.monotonic()+8
    for route in routes[:2]:
        try:
            send_one(route,sender,recipient,content,deadline,test_mode); return
        except DeliveryFailure as error:
            if error.ambiguous: raise
    raise DeliveryFailure()

class Relay:
    def __init__(self, routes, sender, state_path, dedup_key, test_mode=False):
        self.routes=routes; self.sender=sender.lower(); self.state_path=str(state_path)
        self.dedup_key=dedup_key.encode(); self.test_mode=test_mode
        Path(state_path).parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        with sqlite3.connect(self.state_path) as db:
            db.execute('CREATE TABLE IF NOT EXISTS delivery (key TEXT PRIMARY KEY,state TEXT NOT NULL,created REAL NOT NULL)')
        os.chmod(self.state_path,0o600)
    def deliver(self, envelope):
        if len(envelope.rcpt_tos)!=1 or envelope.mail_from.lower()!=self.sender: return '550 sender or recipient rejected'
        content=envelope.original_content
        if len(content)>256*1024: return '552 message too large'
        message=BytesParser(policy=policy.default).parsebytes(content)
        if parseaddr(message.get('From',''))[1].lower()!=self.sender: return '550 sender rejected'
        digest=hmac.new(self.dedup_key,content+b'\0'+envelope.rcpt_tos[0].lower().encode(),hashlib.sha256).hexdigest()
        with sqlite3.connect(self.state_path,timeout=2) as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('DELETE FROM delivery WHERE created < ?', (time.time()-900,))
            existing=db.execute('SELECT state FROM delivery WHERE key=?',(digest,)).fetchone()
            if existing: return '250 already accepted' if existing[0]=='sent' else '451 delivery unresolved'
            db.execute('INSERT INTO delivery VALUES (?,?,?)',(digest,'processing',time.time()))
        try:
            send_with_failover(self.routes,self.sender,envelope.rcpt_tos[0],content,self.test_mode)
        except DeliveryFailure as error:
            with sqlite3.connect(self.state_path) as db:
                if error.ambiguous: db.execute("UPDATE delivery SET state='ambiguous' WHERE key=?",(digest,))
                else: db.execute('DELETE FROM delivery WHERE key=?',(digest,))
            return '451 delivery unresolved' if error.ambiguous else '451 providers unavailable'
        with sqlite3.connect(self.state_path) as db: db.execute("UPDATE delivery SET state='sent' WHERE key=?",(digest,))
        return '250 accepted'
    async def handle_DATA(self, server, session, envelope):
        try: return await asyncio.to_thread(self.deliver,envelope)
        except Exception: return '451 delivery unavailable'

def main():
    import logging
    logging.getLogger('mail.log').setLevel(logging.CRITICAL)
    routes=json.loads(os.environ['AUTH_MAIL_ROUTES'])
    if not isinstance(routes,list) or not 1<=len(routes)<=2: raise ValueError('one or two routes required')
    test_mode=os.getenv('AUTH_MAIL_FIXTURE_ONLY')=='true'
    cert=os.getenv('AUTH_MAIL_TLS_CERT'); key=os.getenv('AUTH_MAIL_TLS_KEY')
    if not test_mode and (not cert or not key): raise ValueError('STARTTLS certificate required')
    context=None
    if cert and key:
        context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.minimum_version=ssl.TLSVersion.TLSv1_2;context.load_cert_chain(cert,key)
    username=os.environ['AUTH_MAIL_RELAY_USER'].encode();password=os.environ['AUTH_MAIL_RELAY_PASSWORD'].encode()
    dedup_key=os.environ['AUTH_MAIL_DEDUP_KEY']
    if len(password)<32 or len(dedup_key)<32: raise ValueError('relay secrets too short')
    def authenticate(server,session,envelope,mechanism,data):
        accepted=isinstance(data,LoginPassword) and secrets.compare_digest(data.login,username) and secrets.compare_digest(data.password,password)
        return AuthResult(success=accepted,handled=False)
    relay=Relay(routes,os.environ['AUTH_MAIL_FROM'],os.getenv('AUTH_MAIL_STATE','/state/delivery.sqlite'),dedup_key,test_mode)
    Controller(relay,hostname='0.0.0.0',port=2525,tls_context=context,require_starttls=not test_mode,auth_required=True,auth_require_tls=not test_mode,authenticator=authenticate,data_size_limit=256*1024).start()
    import threading
    threading.Event().wait()

if __name__=='__main__': main()
