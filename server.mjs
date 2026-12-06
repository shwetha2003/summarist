import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes, scryptSync, timingSafeEqual, createHash} from 'node:crypto';
import {readFileSync, mkdirSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const databasePath = resolve(process.env.DB_PATH || root + '/data/summarist.sqlite');
mkdirSync(dirname(databasePath), {recursive:true});
const db = new DatabaseSync(databasePath);
db.exec("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,guest INTEGER DEFAULT 0,plan TEXT DEFAULT 'Basic',subscription TEXT); CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT, expires INTEGER); CREATE TABLE IF NOT EXISTS library(user_id TEXT,book TEXT,saved INTEGER DEFAULT 0,finished INTEGER DEFAULT 0,PRIMARY KEY(user_id,book));");
const api = 'https://us-central1-summaristt.cloudfunctions.net/';
const prices = {monthly:'Premium', yearly:'Premium Plus'};
const id = () => randomBytes(24).toString('hex');
const hash = token => createHash('sha256').update(token).digest('hex');
const secure = process.env.APP_URL?.startsWith('https:');
const cookiePolicy = secure && process.env.PAGES_ORIGIN
  ? '; SameSite=None; Secure; Partitioned'
  : secure ? '; SameSite=Lax; Secure' : '; SameSite=Lax';
const demo = !process.env.STRIPE_SECRET_KEY && process.env.DEMO_CHECKOUT !== 'false';
const cache = new Map();
const attempts = new Map();
const headers = {'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const fail = (status,message) => { throw Object.assign(new Error(message),{status}); };
const json = (res,value,status=200) => {
  res.writeHead(status,{...headers,'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(JSON.stringify(value));
};
async function body(req) {
  let buffer = '';
  for await (const chunk of req) {
    buffer += chunk;
    if (buffer.length > 8192) fail(413,'Request too large.');
  }
  try { return JSON.parse(buffer); } catch { fail(400,'Invalid request.'); }
}
function cookie(res,token,age) {
  res.setHeader('Set-Cookie','session='+token+'; HttpOnly; Path=/; Max-Age='+age+cookiePolicy);
}
const publicUser = user => user ? {email:user.guest ? 'guest@summarist.demo' : user.email,guest:!!user.guest,plan:user.plan} : null;
const getUser = key => db.prepare('SELECT * FROM users WHERE id=?').get(key);
const detailsOnly = ({summary, ...book}) => book;
const bookList = value => Array.isArray(value) ? value : value?.id ? [value] : [];

async function catalog(endpoint, params) {
  const url = api + endpoint + '?' + new URLSearchParams(params);
  const entry = cache.get(url);
  if (entry && entry.until > Date.now()) return entry.value;
  for (let attempt=0; attempt<2; attempt++) {
    try {
      const response = await fetch(url,{signal:AbortSignal.timeout(7000)});
      if (response.status === 404) return null;
      if (response.ok) {
        const data = await response.json();
        if (cache.size >= 250) cache.delete(cache.keys().next().value);
        cache.set(url,{value:data,until:Date.now()+300000});
        return data;
      }
    } catch {}
  }
  if (entry) return entry.value;
  fail(502,'The book catalog is temporarily unavailable. Please try again.');
}

async function stripe(path, params) {
  const response = await fetch('https://api.stripe.com/v1/' + path,{
    method:params?'POST':'GET',
    headers:{Authorization:'Bearer '+process.env.STRIPE_SECRET_KEY,...(params?{'Content-Type':'application/x-www-form-urlencoded'}:{})},
    body:params ? new URLSearchParams(params) : undefined,
    signal:AbortSignal.timeout(12000)
  });
  if (!response.ok) fail(502,'Stripe could not complete the request. Check your checkout configuration.');
  return response.json();
}
function stripePlan(subscription) {
  if (!['active','trialing'].includes(subscription.status)) return 'Basic';
  const price = subscription.items.data[0]?.price.id;
  if (price === process.env.STRIPE_YEARLY_PRICE) return prices.yearly;
  if (price === process.env.STRIPE_MONTHLY_PRICE) return prices.monthly;
  return 'Basic';
}
async function refreshPlan(user) {
  if (!user) return null;
  if (!demo && (!user.subscription || !process.env.STRIPE_SECRET_KEY)) return {...user,plan:'Basic'};
  if (!user.subscription || !process.env.STRIPE_SECRET_KEY) return user;
  const subscription = await stripe('subscriptions/'+encodeURIComponent(user.subscription));
  const plan = stripePlan(subscription);
  db.prepare('UPDATE users SET plan=? WHERE id=? AND subscription=?').run(plan,user.id,user.subscription);
  return getUser(user.id);
}
const staticFiles = {'/styles.css':'text/css','/app.js':'text/javascript'};
createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost');
    const path = url.pathname;
    if (!path.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405,'Unsupported method.');
      let file = staticFiles[path] ? path : '/index.html';
      let contentType = staticFiles[path] || 'text/html';
      if (/^\/assets\/[\w.-]+\.(png|jpe?g|webp|svg)$/i.test(path)) {
        file = path;
        const ext = path.split('.').at(-1).toLowerCase();
        contentType = 'image/'+({svg:'svg+xml',jpg:'jpeg'}[ext] || ext);
      } else if (!staticFiles[path] && !/^\/(?:for-you|choose-plan|settings|library|(?:book|player)\/[\w-]+)?\/?$/.test(path)) fail(404,'Page not found.');
      let bytes;
      try { bytes = readFileSync(root+'/public'+file); }
      catch (error) { if(error.code==='ENOENT') fail(404,'File not found.'); throw error; }
      const frameAncestors = process.env.PAGES_ORIGIN || "'self'";
      res.writeHead(200,{...headers,'Content-Type':contentType+'; charset=utf-8','Content-Security-Policy':"frame-ancestors 'self'"+(frameAncestors==="'self'"?'':' '+frameAncestors)});
      return res.end(req.method === 'HEAD' ? undefined : bytes);
    }
    if (!['GET','POST'].includes(req.method)) fail(405,'Unsupported method.');
    if (req.method==='POST' && (req.headers['sec-fetch-site']==='cross-site' || !req.headers['content-type']?.startsWith('application/json'))) fail(403,'Request rejected.');
    const session = /(?:^|;\s*)session=([a-f0-9]{48})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    const token = session && hash(session);
    const record = token && db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(token,Date.now());
    let user = record ? getUser(record.user_id) : null;

    if (req.method==='GET' && path==='/api/me') return json(res,{user:publicUser(await refreshPlan(user)),demo});
    if (req.method==='GET' && path==='/api/books') {
      const status = url.searchParams.get('status');
      if (!['selected','recommended','suggested'].includes(status)) fail(400,'Invalid book section.');
      return json(res,bookList(await catalog('getBooks',{status})).map(detailsOnly));
    }
    if (req.method==='GET' && path==='/api/search') {
      const search = (url.searchParams.get('q') || '').trim().slice(0,100);
      return json(res,search ? bookList(await catalog('getBooksByAuthorOrTitle',{search})).map(detailsOnly) : []);
    }
    if (req.method==='GET' && path==='/api/book') {
      const bookId = url.searchParams.get('id') || '';
      if (!/^[\w-]{1,80}$/.test(bookId)) fail(400,'Invalid book.');
      const book = bookList(await catalog('getBook',{id:bookId}))[0];
      if (!book) fail(404,'Book not found.');
      if (url.searchParams.has('player')) {
        if (!user) fail(401,'Log in to open this summary.');
        user = await refreshPlan(user);
        if (book.subscriptionRequired && user.plan==='Basic') fail(403,'Upgrade to open this summary.');
        return json(res,book);
      }
      return json(res,detailsOnly(book));
    }
    if (req.method==='POST' && path==='/api/auth') {
      const key = req.socket.remoteAddress;
      const now = Date.now();
      if (attempts.size > 1000) for (const [ip,item] of attempts) if (item.until < now) attempts.delete(ip);
      const current = attempts.get(key);
      const rate = current?.until > now ? current : {until:now+60000,count:0};
      rate.count++;
      attempts.set(key,rate);
      if (rate.count > 20) fail(429,'Too many attempts. Try again in a minute.');
      const {mode,email:raw,password} = await body(req);
      const email = typeof raw==='string' ? raw.trim().toLowerCase() : '';
      if (mode==='guest') {
        if (!user?.guest) {
          const guestId = id();
          db.prepare('INSERT INTO users(id,email,guest) VALUES(?,?,1)').run(guestId,guestId+'@guest.invalid');
          user = getUser(guestId);
        }
      } else if (mode==='register' || mode==='login') {
        if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400,'Enter a valid email address.');
        if (typeof password!=='string' || password.length>128) fail(400,'Enter a password of up to 128 characters.');
        user = db.prepare('SELECT * FROM users WHERE email=? AND guest=0').get(email);
        if (mode==='register') {
          if (password.length<8) fail(400,'Use at least 8 characters.');
          if (user) fail(409,'An account already uses this email.');
          const userId = id(), salt = id();
          db.prepare('INSERT INTO users(id,email,password) VALUES(?,?,?)').run(userId,email,salt+':'+scryptSync(password,salt,64).toString('hex'));
          user = getUser(userId);
        } else {
          const [salt,expected] = (user?.password || id()+':'+id().padEnd(128,'0')).split(':');
          if (!timingSafeEqual(scryptSync(password,salt,64),Buffer.from(expected,'hex')) || !user) fail(401,'Email or password is incorrect.');
        }
      } else fail(400,'Invalid sign-in option.');
      const fresh = id();
      if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(token);
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(fresh),user.id,now+604800000);
      cookie(res,fresh,604800);
      return json(res,publicUser(user));
    }
    if (req.method==='POST' && path==='/api/logout') {
      if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(token);
      cookie(res,'',0);
      return json(res,{ok:true});
    }
    if (['/api/library','/api/checkout','/api/confirm'].includes(path) && !user) fail(401,'Log in to continue.');
    if (path==='/api/library') {
      if (req.method==='POST') {
        const {book,action} = await body(req);
        if (typeof book!=='string' || !/^[\w-]{1,80}$/.test(book) || !['save','remove','finish'].includes(action)) fail(400,'Invalid library request.');
        db.prepare('INSERT OR IGNORE INTO library(user_id,book) VALUES(?,?)').run(user.id,book);
        if (action==='finish') db.prepare('UPDATE library SET finished=1 WHERE user_id=? AND book=?').run(user.id,book);
        else db.prepare('UPDATE library SET saved=? WHERE user_id=? AND book=?').run(Number(action==='save'),user.id,book);
      }
      return json(res,db.prepare('SELECT book,saved,finished FROM library WHERE user_id=? AND (saved=1 OR finished=1)').all(user.id));
    }
    if (req.method==='POST' && path==='/api/checkout') {
      const {plan} = await body(req);
      if (!Object.hasOwn(prices,plan)) fail(400,'Choose a valid plan.');
      if (demo) {
        db.prepare('UPDATE users SET plan=? WHERE id=?').run(prices[plan],user.id);
        return json(res,{user:publicUser(getUser(user.id))});
      }
      if (user.guest) fail(400,'Create an email account before subscribing.');
      user = await refreshPlan(user);
      if (user.plan!=='Basic') fail(409,'A subscription is already active.');
      const price = process.env[plan==='yearly'?'STRIPE_YEARLY_PRICE':'STRIPE_MONTHLY_PRICE'];
      const base = process.env.APP_URL?.replace(/\/$/,'');
      if (!price || !base || !process.env.STRIPE_SECRET_KEY) fail(503,'Checkout is not configured.');
      const session = await stripe('checkout/sessions',{
        mode:'subscription','line_items[0][price]':price,'line_items[0][quantity]':'1',
        success_url:base+'/settings?checkout={CHECKOUT_SESSION_ID}',cancel_url:base+'/choose-plan',
        client_reference_id:user.id,customer_email:user.email,
        ...(plan==='yearly'?{'subscription_data[trial_period_days]':'7'}:{})
      });
      return json(res,{url:session.url});
    }
    if (req.method==='POST' && path==='/api/confirm') {
      const {session} = await body(req);
      if (!process.env.STRIPE_SECRET_KEY || typeof session!=='string' || !/^cs_[\w]+$/.test(session)) fail(400,'Invalid checkout session.');
      const checkout = await stripe('checkout/sessions/'+encodeURIComponent(session));
      if (checkout.client_reference_id!==user.id || checkout.status!=='complete' || !checkout.subscription) fail(403,'This checkout could not be verified.');
      const subscription = await stripe('subscriptions/'+encodeURIComponent(checkout.subscription));
      const plan = stripePlan(subscription);
      if (plan==='Basic') fail(409,'The subscription is not active.');
      db.prepare('UPDATE users SET plan=?,subscription=? WHERE id=?').run(plan,subscription.id,user.id);
      return json(res,publicUser(getUser(user.id)));
    }
    fail(404,'Endpoint not found.');
  } catch (error) {
    if (!error.status) console.error(error);
    if (res.headersSent) return res.end();
    json(res,{error:error.status ? error.message : 'Something went wrong.'},error.status || 500);
  }
}).listen(Number(process.env.PORT || 3000),()=>console.log('Summarist is running on port '+(process.env.PORT || 3000)));
