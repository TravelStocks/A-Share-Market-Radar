"""盘面雷达。仅监听本机，只在页面请求时采集行情。"""
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit,parse_qs
from urllib.request import urlopen
import threading,json,re,logging,time,sys,gzip,webbrowser,os,socket
from market import build,clock,trading,dt
from minutes import fetch_minutes
from tracking import record
from reseal import enrich_reseal
from compare import get_comparison

ROOT=Path(__file__).resolve().parent
PORT=18763
URL=f'http://127.0.0.1:{PORT}/'
DATA=ROOT.parent.parent/'work'/'data' if (ROOT.parent.parent/'work').is_dir() else ROOT/'cache'
DATA.mkdir(exist_ok=True)
LOCK=threading.Lock()
ML=[threading.Lock() for _ in range(29)]
SLOTS=threading.Semaphore(4)
def encode(d):
    return json.dumps(d,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()

def store(p,d):
    f=p.with_suffix('.tmp')
    f.write_bytes(encode(d))
    os.replace(f,p)

def load(p):
    try:return json.loads(p.read_bytes())
    except Exception:return {}

FILE=DATA/'market.json'
saved=load(FILE)
WINDOW=DATA/'observations.json'
window=load(WINDOW)
last_run=0
last_error=''

def transition(old,new):
    same=old.get('day')==new['day']
    events=old.get('events',[]) if same else []
    prev={(s['code'],s['kind']):s for s in old.get('stocks',[])}
    active={(s['code'],s['kind']) for s in new['stocks']}
    live=trading(clock()) and new['day']==clock().date().isoformat()
    for s in new['stocks']:
        c,k=s['code'],s['kind']
        event=''
        if k=='down':event='跌停'
        elif k=='broken':event='炸板'
        elif s['count']:event='回封'
        else:event='涨停'
        stamp=s['last'] or s['first']
        if same and (c,k) in prev:
            if prev[c,k]['count']==s['count'] and prev[c,k]['last']==s['last']:continue
        if same and k=='broken' and live:stamp=clock().strftime('%H:%M:%S')
        # No start-of-day break time can be inferred from an initial broken stock.
        if k=='broken' and (not live or not same):continue
        if stamp:
            events=[{'code':c,'name':s['name'],'time':stamp,'type':event,'group':s['group']}]+events
    if same and live and not new['warnings']:
        for (c,k),s in prev.items():
            if k=='down' and (c,k) not in active:
                events=[{'code':c,'name':s['name'],'time':clock().strftime('%H:%M:%S'),
                         'type':'翘板','group':s['group']}]+events
    return sorted(events,key=lambda x:x['time'],reverse=True)[:90]

def market(force=False):
    global last_run,last_error,saved,window
    with LOCK:
        now=clock()
        ttl=8 if force or trading(now) else 90
        if time.monotonic()-last_run>=ttl or not last_run:
            try:
                d=build(saved)
                d['events']=transition(saved,d)
                now=clock()
                enrich_reseal(d,saved,now)
                window=record(d,window,DATA,now)
                store(WINDOW,window)
                store(FILE,d)
                saved=d
                last_error=''
            except Exception as exc:
                logging.exception('行情刷新失败')
                last_error='行情源暂时无法更新，正在显示最近一次成功快照'
                if not saved:raise RuntimeError('行情暂不可用，请稍后重试') from exc
            finally:last_run=time.monotonic()
        now=clock()
        today=now.date().isoformat()
        running=trading(now)
        current=saved['day']==today
        tm=now.strftime('%H%M')
        msg=last_error
        if running and not current:msg=msg or '暂未取得今日行情，显示上一交易日'
        stamp=saved['stamp']
        if not msg and running and current and stamp:
            delta=(int(tm[:2])-int(stamp[:2]))*60+int(tm[2:])-int(stamp[2:])
            if tm>='1259' and stamp<='1130':delta-=90
            if delta>3:msg='板块时标落后，请留意行情延迟'
        state='交易中' if running and current and tm<'1500' else '午间休市' if current and '1131'<=tm<'1300' else '已收盘'
        if current and tm<'0930':state='集合竞价' if tm>='0915' else '盘前'
        return dict(saved,status=state,stale=msg,active=running and current,serverTime=now.isoformat(timespec='seconds'),
                    next=10 if running else (30 if '0900'<=tm<='0930' or '1255'<=tm<='1300' else 90))

def minute(c,day):
    if not re.fullmatch(r'[0-9]{6}',c) or day!=saved.get('day') or not any(s['code']==c for s in saved['stocks']):
        raise ValueError('个股或交易日已更新，请刷新')
    p=DATA/f'{day}-{c}.json'
    with ML[int(c)%len(ML)]:
        d=load(p)
        if d and d.get('day')==day and d.get('code')==c:
            closed=d['points'][-1][0]=='15:00' and (day<clock().date().isoformat() or clock().hour>=15)
            if closed or time.time()-p.stat().st_mtime<22:return d
        try:
            with SLOTS:r=fetch_minutes(c,day)
            store(p,r)
            return r
        except Exception:
            if d:return dict(d,stale=True)
            raise

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def send(self,data,kind='application/json',status=200):
        if not isinstance(data,bytes):data=encode(data)
        self.send_response(status)
        self.send_header('Content-Type',kind+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'")
        if len(data)>2000 and 'gzip' in self.headers.get('Accept-Encoding',''):
            data=gzip.compress(data,compresslevel=3)
            self.send_header('Content-Encoding','gzip')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.headers.get('Host') not in (f'127.0.0.1:{PORT}',f'localhost:{PORT}'):
            return self.send({},status=403)
        path=urlsplit(self.path)
        q=parse_qs(path.query)
        try:
            if path.path in ('/','/index.html'):return self.send((ROOT/'index.html').read_bytes(),'text/html')
            if path.path=='/style.css':return self.send((ROOT/'style.css').read_bytes(),'text/css')
            if path.path=='/app.js':return self.send((ROOT/'app.js').read_bytes(),'text/javascript')
            if path.path=='/insights.js':return self.send((ROOT/'insights.js').read_bytes(),'text/javascript')
            if path.path=='/ping':return self.send({'app':'market-radar'})
            if path.path=='/market':return self.send(market('now' in q))
            if path.path=='/compare':
                view=saved
                codes=q.get('ids',[''])[0].split(',')
                if (q.get('day',[''])[0]!=view.get('day') or len(set(codes))!=2 or len(codes)!=2 or
                    not set(codes).issubset({x['id'] for x in view['sectors']})):
                    return self.send({'error':'请选择两个同日板块'},status=400)
                return self.send(dict(day=view['day'],stamp=view['stamp'],rows=get_comparison(view,codes)))
            if path.path=='/minutes':return self.send(minute(q.get('code',[''])[0],q.get('day',[''])[0]))
            self.send({},status=404)
        except (ConnectionResetError,BrokenPipeError,ConnectionAbortedError):pass
        except Exception as exc:
            logging.warning('%r',exc)
            self.send({'error':str(exc) if isinstance(exc,(RuntimeError,LookupError,ValueError)) else '暂时无法读取行情'},status=503)

class LocalServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can silently bind two listeners to the same port.
    allow_reuse_address=os.name!='nt'
    allow_reuse_port=False
    def server_bind(self):
        if os.name=='nt':
            self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()

def already_running():
    try:
        with urlopen(URL+'ping',timeout=.6) as r:
            return json.load(r).get('app')=='market-radar'
    except Exception:return False

if __name__=='__main__':
    logging.basicConfig(filename=DATA/'server.log',encoding='utf8',level=logging.WARNING,
                        format='%(asctime)s %(levelname)s %(message)s')
    if already_running():
        if '--open' in sys.argv:webbrowser.open(URL)
        sys.exit(0)
    try:server=LocalServer(('127.0.0.1',PORT),Handler)
    except OSError:
        if already_running():
            if '--open' in sys.argv:webbrowser.open(URL)
            sys.exit()
        raise
    if '--open' in sys.argv:webbrowser.open(URL)
    print('盘面雷达  '+URL+'    关闭本窗口可停止服务')
    try:server.serve_forever()
    except KeyboardInterrupt:pass
    finally:server.server_close()
