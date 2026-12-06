const app = document.querySelector('#app');
const modal = document.querySelector('#auth');
const logo = '<a href="/" aria-label="Summarist home"><img class="logo" src="/assets/logo.png" alt="Summarist"></a>';
const escape = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const safeUrl = value => typeof value==='string' && /^https:\/\//i.test(value) ? escape(value) : '';
const formatTime = seconds => Number.isFinite(seconds) ? Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0') : '—';
const cover = (book,extra='') => book.imageLink ? '<img class="cover '+extra+'" src="'+safeUrl(book.imageLink)+'" alt="" referrerpolicy="no-referrer">' : '<span class="cover '+extra+'"></span>';
const bookLink = book => '/book/'+encodeURIComponent(book.id);
const pill = book => book.subscriptionRequired ? '<span class="pill">Premium</span>' : '';
const skeleton = '<div class="skeleton" role="status" aria-label="Loading"></div>';
const message = text => '<p class="notice" role="status">'+escape(text)+'</p>';
const authButton = (label='Log in') => '<button class="primary" data-auth>'+label+'</button>';
let user = null, demo = false, accountError = '';
let authReturn = '/for-you';

async function api(path, data, signal) {
  const result = await fetch('/api/'+path,data===undefined ? {signal} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const payload = await result.json();
  if (!result.ok) throw Object.assign(new Error(payload.error),{status:result.status});
  return payload;
}
function openAuth(target='/for-you',mode='login') {
  authReturn = target;
  modal.innerHTML = '<button class="close" aria-label="Close">×</button><h2>'+ (mode==='login'?'Log in to Summarist':'Create an account')+'</h2>'+
    '<button class="guest wide" data-guest>Continue as guest</button><div class="divider">or</div>'+
    '<form novalidate><label>Email<input required type="email" name="email" autocomplete="email"></label>'+
    '<label>Password<input required type="password" name="password" autocomplete="'+(mode==='login'?'current-password':'new-password')+'"></label>'+
    '<p class="error" role="alert"></p><button class="primary wide" type="submit">'+(mode==='login'?'Log in':'Sign up')+'</button></form>'+
    '<button class="text-button wide" data-switch>'+(mode==='login'?'New to Summarist? Sign up':'Already have an account? Log in')+'</button>';
  const submit = async data => {
    const buttons = modal.querySelectorAll('button:not(.close)');
    buttons.forEach(button=>button.disabled=true);
    try {
      await api('auth',data);
      location.assign(authReturn);
    } catch(error) {
      modal.querySelector('.error').textContent = error.message;
      buttons.forEach(button=>button.disabled=false);
    }
  };
  modal.querySelector('.close').onclick = ()=>modal.close();
  modal.querySelector('[data-switch]').onclick = ()=>openAuth(target,mode==='login'?'register':'login');
  modal.querySelector('[data-guest]').onclick = ()=>submit({mode:'guest'});
  modal.querySelector('form').onsubmit = event=>{
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    submit({mode,email:fields.get('email'),password:fields.get('password')});
  };
  if (!modal.open) modal.showModal();
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-auth]');
  if (button) openAuth(button.dataset.auth || '/for-you');
});
function home() {
  app.innerHTML = '<header class="marketing-nav wrap">'+logo+'<nav><a href="/for-you">Explore books</a>'+(user?'<a class="primary" href="/settings">My account</a>':authButton())+'</nav></header>'+
    '<main><section class="hero wrap"><div><h1>Big ideas.<br>Small reading time.</h1><p>Read or listen to the key ideas from nonfiction books in minutes.</p><div class="actions"><a class="primary" href="/for-you">Explore the catalog</a></div></div><img src="/assets/landing.png" alt=""></section>'+
    '<section class="benefits"><div class="wrap"><h2>Build a reading habit that fits your day</h2><div class="three"><article><h3>Read anywhere</h3><p>Browse quick summaries and revisit the ideas you want to remember.</p></article><article><h3>Listen on the go</h3><p>Play audio summaries and pick up the section you want to hear.</p></article><article><h3>Find your next book</h3><p>Discover books on productivity, business, leadership and more.</p></article></div></div></section>'+
    '</main><footer class="wrap">Summarist <a href="/choose-plan">View plans</a></footer>';
}
function shell(active) {
  const links = [['/for-you','For you','⌂'],['/library','Library','▤'],['','Highlights','◇'],['','Search','⌕'],['/settings','Settings','⚙'],['','Help & Support','ⓘ']];
  app.innerHTML = '<aside class="sidebar" id="sidebar">'+logo+'<nav aria-label="App">'+links.map(([href,label,icon])=>
    href ? '<a href="'+href+'" '+(active===href?'aria-current="page"':'')+'><span aria-hidden="true">'+icon+'</span>'+label+'</a>' :
      '<span class="disabled" aria-disabled="true"><span aria-hidden="true">'+icon+'</span>'+label+'</span>').join('')+
    '<button id="account-action"'+(user?'':' data-auth')+'><span aria-hidden="true">⇥</span>'+(user?'Log out':'Log in')+'</button></nav></aside>'+
    '<div class="workspace"><header class="toolbar"><button id="menu" aria-label="Toggle navigation" aria-expanded="false" aria-controls="sidebar">☰</button>'+
    '<div class="search"><label for="search-input">Search books</label><input id="search-input" type="search" placeholder="Search by title or author" autocomplete="off"><div id="results" hidden></div></div></header><main id="content" class="content" tabindex="-1"></main></div>';
  const menu = document.querySelector('#menu');
  menu.onclick=()=>menu.setAttribute('aria-expanded',String(document.querySelector('.sidebar').classList.toggle('open')));
  if (user) document.querySelector('#account-action').onclick=async()=>{
    try { await api('logout',{}); location.assign('/for-you'); }
    catch(error) { document.querySelector('#content').insertAdjacentHTML('afterbegin',message(error.message)); }
  };
  const input=document.querySelector('#search-input'), results=document.querySelector('#results');
  let timer, controller;
  input.oninput=()=>{
    clearTimeout(timer);
    controller?.abort();
    const query=input.value.trim();
    results.hidden=!query;
    if (!query) return;
    results.innerHTML=skeleton;
    timer=setTimeout(async()=>{
      controller=new AbortController();
      try {
        const books=await api('search?q='+encodeURIComponent(query),undefined,controller.signal);
        results.innerHTML=books.length?books.map(book=>'<a href="'+bookLink(book)+'">'+cover(book)+'<span><strong>'+escape(book.title)+'</strong><small>'+escape(book.author)+'</small></span></a>').join(''):message('No books match your search.');
      } catch(error) { if(error.name!=='AbortError') results.innerHTML=message(error.message); }
    },300);
  };
  input.onkeydown=event=>{ if(event.key==='Escape') results.hidden=true; };
  input.onfocus=()=>{ if(input.value.trim()) results.hidden=false; };
  document.addEventListener('click',event=>{if(!event.target.closest('.search'))results.hidden=true;});
  return document.querySelector('#content');
}
function duration(book) {
  return safeUrl(book.audioLink) ? '<span data-duration="'+safeUrl(book.audioLink)+'">—</span>' : '—';
}
function durations(container) {
  const queue = Array.from(container.querySelectorAll('[data-duration]'));
  async function load() {
    while (queue.length) {
      const element=queue.shift();
      const audio=new Audio();
      const seconds=await new Promise(resolve=>{
        let timer;
        const finish=value=>{
          clearTimeout(timer);
          audio.onloadedmetadata=audio.onerror=null;
          audio.removeAttribute('src');
          audio.load();
          resolve(value);
        };
        timer=setTimeout(()=>finish(NaN),10000);
        audio.preload='metadata';
        audio.onloadedmetadata=()=>finish(audio.duration);
        audio.onerror=()=>finish(NaN);
        audio.src=element.dataset.duration;
      });
      element.textContent=formatTime(seconds);
    }
  }
  for(let i=0;i<Math.min(4,queue.length);i++) load();
}
function cards(books) {
  return '<div class="book-grid">'+books.map(book=>'<a class="book-card" href="'+bookLink(book)+'">'+pill(book)+cover(book)+
    '<strong>'+escape(book.title)+'</strong><small>'+escape(book.author)+'</small><span class="meta">'+duration(book)+' · ★ '+escape(book.averageRating || '—')+'</span></a>').join('')+'</div>';
}
async function forYou(content) {
  const sections=[['selected','Selected book',''],['recommended','Recommended for you','Explore more key ideas'],['suggested','Suggested books','Find your next read']];
  content.innerHTML='<h1>For you</h1>'+sections.map(([key,title,subtitle])=>'<section class="shelf"><h2>'+title+'</h2>'+(subtitle?'<p class="muted">'+subtitle+'</p>':'')+'<div id="'+key+'">'+skeleton+'</div></section>').join('');
  await Promise.all(sections.map(async ([key])=>{
    const node=document.getElementById(key);
    try {
      const books=await api('books?status='+key);
      const book=books[0];
      node.innerHTML=!book?message('No books available in this section.'):key!=='selected'?cards(books):
        '<a class="featured" href="'+bookLink(book)+'">'+cover(book)+'<div>'+pill(book)+'<h3>'+escape(book.title)+'</h3><p>'+escape(book.subTitle)+'</p><small>'+escape(book.author)+' · '+duration(book)+'</small></div><span class="play-badge" aria-hidden="true">▶</span></a>';
      durations(node);
    } catch(error) { node.innerHTML=message(error.message); }
  }));
}
async function details(content,id) {
  const book=await api('book?id='+encodeURIComponent(id));
  content.innerHTML='<section class="detail"><div>'+pill(book)+'<h1>'+escape(book.title)+'</h1><p class="author">'+escape(book.author)+'</p><p class="lede">'+escape(book.subTitle)+'</p>'+
    '<div class="facts"><span>★ '+escape(book.averageRating)+' ('+escape(book.totalRating)+')</span><span>◷ '+duration(book)+'</span><span>'+escape(book.type)+'</span><span>'+escape(book.keyIdeas)+' key ideas</span></div>'+
    '<div class="actions"><button class="primary" data-open="read">Read</button><button class="secondary" data-open="listen">Listen</button></div><button class="text-button" id="save">＋ Add title to My Library</button></div>'+cover(book)+'</section>'+
    '<section class="prose"><h2>What’s it about?</h2><div class="tags">'+(Array.isArray(book.tags)?book.tags:[]).map(tag=>'<span>'+escape(tag)+'</span>').join('')+'</div><p>'+escape(book.bookDescription)+'</p><h2>About the author</h2><p>'+escape(book.authorDescription)+'</p><p class="error" id="save-error" role="alert"></p></section>';
  durations(content);
  content.querySelectorAll('[data-open]').forEach(button=>button.onclick=()=>{
    const target='/player/'+id+(button.dataset.open==='listen'?'?mode=listen':'');
    if (!user) openAuth(target);
    else location.assign(book.subscriptionRequired&&user.plan==='Basic'?'/choose-plan':target);
  });
  const save=content.querySelector('#save');
  let saved=false;
  const update = rows=>{
    saved=rows.some(row=>row.book===id && row.saved);
    save.textContent=saved?'✓ Remove title from My Library':'＋ Add title to My Library';
  };
  if (user) {
    save.disabled=true;
    api('library').then(update).catch(error=>{content.querySelector('#save-error').textContent=error.message;}).finally(()=>save.disabled=false);
  }
  save.onclick=async()=>{
    if(!user) return openAuth(location.pathname);
    save.disabled=true;
    try {update(await api('library',{book:id,action:saved?'remove':'save'}));}
    catch(error){content.querySelector('#save-error').textContent=error.message;}
    finally{save.disabled=false;}
  };
}
async function player(content,id) {
  let book;
  try {book=await api('book?player=1&id='+encodeURIComponent(id));}
  catch(error){
    if(error.status===401){content.innerHTML='<h1>Book summary</h1>'+message(error.message)+authButton();openAuth(location.pathname+location.search);return;}
    if(error.status===403){location.replace('/choose-plan');return;}
    throw error;
  }
  content.innerHTML='<article class="prose reader"><a href="'+bookLink(book)+'">← Book details</a><h1>'+escape(book.title)+'</h1><p class="author">'+escape(book.author)+'</p><h2>Summary</h2><div class="summary">'+escape(book.summary)+'</div></article>'+
    '<section class="player" aria-label="Audio player"><div class="now-playing">'+cover(book)+'<div><strong>'+escape(book.title)+'</strong><small>'+escape(book.author)+'</small></div></div>'+
    '<div class="controls"><div class="transport"><button id="back" aria-label="Back 10 seconds">↶ 10</button><button class="primary" id="play">Play</button><button id="stop">Stop</button><button id="forward" aria-label="Forward 10 seconds">10 ↷</button></div>'+
    '<div class="timeline"><span id="elapsed">0:00</span><input type="range" value="0" min="0" max="0" step="0.1" aria-label="Seek audio"><span id="duration">—</span></div><p class="error" role="alert"></p></div>'+
    '<audio preload="metadata" src="'+safeUrl(book.audioLink)+'"></audio></section>';
  const audio=content.querySelector('audio'), seek=content.querySelector('[type=range]'), play=content.querySelector('#play'), error=content.querySelector('.error');
  const sync=()=>{
    seek.disabled=!Number.isFinite(audio.duration);
    seek.max=Number.isFinite(audio.duration)?audio.duration:0;
    seek.value=audio.currentTime;
    content.querySelector('#elapsed').textContent=formatTime(audio.currentTime);
    content.querySelector('#duration').textContent=formatTime(audio.duration);
    play.textContent=audio.paused?'Play':'Pause';
  };
  ['timeupdate','loadedmetadata','play','pause'].forEach(name=>audio.addEventListener(name,sync));
  audio.onerror=()=>{error.textContent='Audio is temporarily unavailable.';};
  audio.onended=()=>api('library',{book:id,action:'finish'}).catch(e=>error.textContent=e.message);
  const move=seconds=>{if(Number.isFinite(audio.duration)) audio.currentTime=Math.max(0,Math.min(seconds,audio.duration));};
  seek.oninput=()=>move(Number(seek.value));
  play.onclick=()=>audio.paused?audio.play().catch(()=>error.textContent='Audio could not be played.'):audio.pause();
  content.querySelector('#stop').onclick=()=>{audio.pause();move(0);};
  content.querySelector('#back').onclick=()=>move(audio.currentTime-10);
  content.querySelector('#forward').onclick=()=>move(audio.currentTime+10);
  sync();
  if(new URLSearchParams(location.search).get('mode')==='listen') play.focus();
}
async function library(content) {
  if(!user){content.innerHTML='<h1>My Library</h1>'+message('Log in to see your saved and finished books.')+authButton();return;}
  const rows=await api('library');
  const books=await Promise.allSettled(rows.map(row=>api('book?id='+encodeURIComponent(row.book))));
  content.innerHTML='<h1>My Library</h1>'+[['saved','Saved books'],['finished','Finished books']].map(([key,title])=>{
    const found=books.flatMap((result,index)=>rows[index][key]&&result.status==='fulfilled'?[result.value]:[]);
    return '<section class="shelf"><h2>'+title+'</h2>'+(found.length?cards(found):message('No '+key+' books yet.'))+'</section>';
  }).join('')+(books.some(item=>item.status==='rejected')?message('Some titles could not be loaded.'):'');
  durations(content);
}
async function settings(content) {
  const session=new URLSearchParams(location.search).get('checkout');
  let paymentError='';
  if(session&&user){
    try{user=await api('confirm',{session});history.replaceState(null,'','/settings');}
    catch(error){paymentError=error.message;}
  }
  content.innerHTML='<h1>Settings</h1>'+(accountError?message(accountError):'')+(paymentError?message(paymentError):'')+
    (!user?'<div class="empty"><img src="/assets/login.png" alt=""><h2>Log in to view your account</h2>'+authButton()+'</div>':
      '<section class="settings-row"><h2>Subscription plan</h2><p>'+escape(user.plan)+'</p>'+(user.plan==='Basic'?'<a class="primary" href="/choose-plan">Upgrade</a>':'')+'</section><section class="settings-row"><h2>Email</h2><p>'+escape(user.email)+'</p></section>');
}
function pricing() {
  app.innerHTML='<header class="marketing-nav wrap">'+logo+'<a href="/for-you">Browse books</a></header>'+
    '<main><section class="pricing-hero"><div class="wrap"><div><h1>Make time for more books</h1><p>Unlock the full catalog of book summaries in audio and text.</p></div><img src="/assets/pricing-top.png" alt=""></div></section>'+
    '<section class="pricing wrap"><h2>Choose your plan</h2><form><fieldset><legend class="sr-only">Subscription period</legend>'+
    '<label class="plan"><input name="plan" type="radio" value="yearly" checked><span><strong>Premium Plus · Yearly</strong><small>7-day free trial</small></span><b>$59.99 / year</b></label>'+
    '<label class="plan"><input name="plan" type="radio" value="monthly"><span><strong>Premium · Monthly</strong><small>Billed monthly</small></span><b>$9.99 / month</b></label></fieldset>'+
    (demo?'<p class="muted">Demo checkout. No payment will be collected.</p>':'')+
    '<button type="submit" class="primary">Start your 7-day free trial</button><p class="error" role="alert"></p></form>'+
    '<div class="faq"><h2>Frequently asked questions</h2><details><summary>What is included?</summary><p>Both plans unlock every summary and audio track in the catalog.</p></details><details><summary>How does the free trial work?</summary><p>The yearly plan starts with seven free days. Cancel before the trial ends to avoid renewal charges.</p></details><details><summary>Can I keep a reading list?</summary><p>Save books to My Library and see which audio summaries you’ve finished.</p></details></div></section></main>';
  const form=app.querySelector('form'), button=form.querySelector('button');
  form.onchange=()=>button.textContent=form.elements.plan.value==='yearly'?'Start your 7-day free trial':'Continue with monthly plan';
  form.onsubmit=async event=>{
    event.preventDefault();
    if(!user) return openAuth('/choose-plan');
    button.disabled=true;
    try {
      const result=await api('checkout',{plan:form.elements.plan.value});
      location.assign(result.url || '/settings');
    } catch(error){form.querySelector('.error').textContent=error.message;button.disabled=false;}
  };
}

async function start() {
  const path=location.pathname.replace(/\/$/,'') || '/';
  if(path==='/'){home();try{({user}=await api('me'));if(user)home();}catch{}return;}
  app.innerHTML='<main class="content">'+skeleton+'</main>';
  try {({user,demo}=await api('me'));} catch(error){accountError=error.message;}
  if(path==='/choose-plan'){pricing();return;}
  const content=shell(path.startsWith('/book/')||path.startsWith('/player/')?'/for-you':path);
  content.innerHTML=skeleton;
  try {
    if(path==='/for-you') await forYou(content);
    else if(path==='/settings') await settings(content);
    else if(path==='/library') await library(content);
    else if(path.startsWith('/book/')) await details(content,path.split('/')[2]);
    else if(path.startsWith('/player/')) await player(content,path.split('/')[2]);
  } catch(error){content.innerHTML=message(error.message);}
}
start();
