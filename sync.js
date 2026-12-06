/* 職場での共有（ケア記録アプリ・管理職AIアプリ共通）
   保存先：管理者の Google ドライブ（Google Apps Script のウェブアプリ経由）。
   各データは「種類（col）＋ID」ごとに更新時刻つきで保存し、新しいほうを残す。
   接続先URLと合言葉は端末に保存し、招待リンク（#join=…）で職員に配る。 */
(function(){
'use strict';
const CK='kaigo-sync-v1',QK='kaigo-sync-queue-v1';
const ls={get(k,d){try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const hm=d=>`${d.getMonth()+1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
let A=null,busy=false,again=false,timer=0,memQ=null;const st={state:'off',at:'',err:''};const subs=[];
const conf=()=>ls.get(CK,{});
const setConf=c=>ls.set(CK,c);
const isOn=()=>{const c=conf();return !!(c.url&&c.key)};
const colsKey=()=>A?A.cols.join(','):'';
function queue(){return memQ||ls.get(QK,[])}
function setQueue(q){if(ls.set(QK,q))memQ=null;else memQ=q}
function notify(){subs.forEach(f=>{try{f(st)}catch(e){}})}

async function api(body,c=conf()){
  let r;try{r=await fetch(c.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(Object.assign({},body,{key:c.key})),redirect:'follow'})}
  catch(e){throw new Error('共有先につながりませんでした（インターネット接続か、URLを確認してください）')}
  let j=null;try{j=await r.json()}catch(e){throw new Error('共有先の応答を読めませんでした。デプロイの「アクセスできるユーザー」が「全員」になっているか確認してください')}
  if(!j.ok)throw new Error(j.error==='unauthorized'?'合言葉が違います。管理者から新しい招待リンクをもらってください':(j.error||'共有先でエラーが起きました'));
  return j;
}
/* ページから：保存したデータを共有に送る */
function put(col,id,data,updated,deleted){
  if(!isOn())return;
  const q=queue().filter(x=>!(x.col===col&&x.id===String(id)));
  q.push({col,id:String(id),updated:updated||Date.now(),deleted:!!deleted,data:deleted?null:data});
  setQueue(q);st.state=st.state==='off'?'ok':st.state;notify();
  clearTimeout(timer);timer=setTimeout(sync,800);
}
async function flush(){
  let q=queue();
  while(q.length){
    const batch=[];let size=0;for(const it of q){const s=JSON.stringify(it).length;if(batch.length&&(size+s>3e6||batch.length>=25))break;batch.push(it);size+=s}
    await api({op:'put',items:batch});
    const sent=new Set(batch.map(x=>x.col+'|'+x.id+'|'+x.updated));
    q=queue().filter(x=>!sent.has(x.col+'|'+x.id+'|'+x.updated));setQueue(q);
  }
}
async function pull(){
  const c=conf();c.since=c.since||{};const k=colsKey();
  const j=await api({op:'pull',cols:k,since:c.since[k]||''});
  if(j.items&&j.items.length&&A)A.apply(j.items.filter(x=>A.cols.includes(x.col)).sort((a,b)=>(a.updated||0)-(b.updated||0)));
  const c2=conf();c2.since=c2.since||{};c2.since[k]=j.now;setConf(c2);
}
async function sync(){
  if(!A||!isOn())return;
  if(busy){again=true;return}
  if(typeof navigator!=='undefined'&&navigator.onLine===false){st.state='offline';notify();return}
  busy=true;st.state='syncing';notify();
  try{
    const c=conf();c.init=c.init||{};const k=colsKey();
    if(!c.init[k]){const all=A.all().map(x=>Object.assign({deleted:false},x,{id:String(x.id)}));const q=queue().filter(x=>!all.some(a=>a.col===x.col&&a.id===x.id));setQueue(q.concat(all));c.init[k]=true;setConf(c)}
    await flush();await pull();st.state='ok';st.err='';st.at=hm(new Date());
  }catch(e){st.state='error';st.err=e.message}
  busy=false;notify();
  if(again){again=false;setTimeout(sync,300)}
}
function statusText(){
  if(!isOn())return '共有していません（この端末だけに保存）';
  const n=queue().length;
  if(st.state==='syncing')return '職場の共有と同期しています…';
  if(st.state==='offline')return `オフラインです。つながったら送ります${n?`（未送信${n}件）`:''}`;
  if(st.state==='error')return `同期できませんでした：${st.err}${n?`（未送信${n}件）`:''}`;
  return `職場で共有中${st.at?`・${st.at}に同期`:''}${n?`・未送信${n}件`:''}`;
}

/* ---------- Google Apps Script（管理者が1回だけ貼り付ける） ---------- */
function scriptCode(key){return `// 管理職AI・ケア記録 共有用スクリプト
// データは、このスクリプトを作ったGoogleアカウントのドライブ「管理職AI_共有データ」フォルダに保存されます。
const SECRET = '${key}';   // 合言葉（招待リンクに含まれます。変えたら招待し直してください）
const FOLDER_NAME = '管理職AI_共有データ';

function folder_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('FOLDER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder(FOLDER_NAME);
  p.setProperty('FOLDER', f.getId());
  return f;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet(e) { return out_({ ok: true, app: 'kanri-ai-sync' }); }
function doPost(e) {
  let b = {};
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'bad request' }); }
  if (b.key !== SECRET) return out_({ ok: false, error: 'unauthorized' });
  const f = folder_(), now = new Date();
  if (b.op === 'ping') return out_({ ok: true, now: now.toISOString() });
  if (b.op === 'put') {
    const lock = LockService.getScriptLock(); lock.waitLock(20000);
    try {
      (b.items || []).forEach(function (it) {
        if (!/^[a-z]+$/.test(it.col) || !/^[\\w-]{1,80}$/.test(String(it.id))) return;
        const name = it.col + '__' + it.id + '.json', ex = f.getFilesByName(name);
        if (ex.hasNext()) {
          const file = ex.next(); let cur = {};
          try { cur = JSON.parse(file.getBlob().getDataAsString()); } catch (x) {}
          if ((cur.updated || 0) >= (it.updated || 0)) return;   // 新しいほうを残す
          file.setContent(JSON.stringify(it));
        } else {
          f.createFile(name, JSON.stringify(it), MimeType.PLAIN_TEXT);
        }
      });
      return out_({ ok: true, now: now.toISOString() });
    } finally { lock.releaseLock(); }
  }
  if (b.op === 'pull') {
    const cols = String(b.cols || '').split(',').filter(function (c) { return /^[a-z]+$/.test(c); });
    const since = b.since ? new Date(new Date(b.since).getTime() - 10000) : null, items = [];
    cols.forEach(function (c) {
      let q = "title contains '" + c + "__'";
      if (since) q += " and modifiedDate > '" + Utilities.formatDate(since, 'UTC', "yyyy-MM-dd'T'HH:mm:ss") + "'";
      const it = f.searchFiles(q);
      while (it.hasNext()) {
        const file = it.next();
        if (file.getName().indexOf(c + '__') !== 0) continue;
        try { items.push(JSON.parse(file.getBlob().getDataAsString())); } catch (x) {}
      }
    });
    return out_({ ok: true, now: now.toISOString(), items: items });
  }
  return out_({ ok: false, error: 'unknown op' });
}
`}
const newKey=()=>{const a=new Uint8Array(18);crypto.getRandomValues(a);return btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
const b64=s=>btoa(unescape(encodeURIComponent(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>decodeURIComponent(escape(atob(s.replace(/-/g,'+').replace(/_/g,'/'))));
function inviteLink(withAi){const c=conf();const o={u:c.url,k:c.key};
  if(withAi){const a=ls.get('kaigo-ai-v1',{});if(a.key){o.a=a.key;o.m=a.model}}
  return location.href.replace(/[#?].*$/,'').replace(/[^/]*$/,'')+'ai.html#join='+b64(JSON.stringify(o))}
function enable(url,key){setConf({url,key,since:{},init:{}});st.state='ok';st.err='';sync()}

/* ---------- 画面（ページのデザイン変数を借りる） ---------- */
const css=`.ks-scrim{position:fixed;inset:0;background:rgba(20,14,4,.45);display:flex;align-items:flex-end;justify-content:center;z-index:50}
.ks-sheet{background:var(--bg,#fff);color:var(--ink,#1d1a16);width:100%;max-width:720px;max-height:92%;border-radius:22px 22px 0 0;display:flex;flex-direction:column;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP",sans-serif}
@media(min-width:760px){.ks-scrim{align-items:center}.ks-sheet{border-radius:22px}}
.ks-h{display:flex;align-items:center;gap:8px;padding:14px 16px 6px}.ks-h h3{flex:1;margin:0;font-size:18px}
.ks-x{border:1px solid var(--line,#ddd);background:var(--card,var(--bg,#fff));border-radius:999px;width:44px;height:44px;font-size:20px;cursor:pointer;color:inherit}
.ks-b{overflow:auto;padding:4px 16px calc(env(safe-area-inset-bottom,0px) + 20px)}
.ks-box{border:1px solid var(--line,#ddd);border-radius:16px;padding:14px;margin-bottom:12px;background:var(--card,var(--bg,#fff))}
.ks-box h4{margin:0 0 6px;font-size:16px}
.ks-p{margin:0 0 8px}.ks-m{color:var(--sub,#666);font-size:13px;margin:6px 0 0}
.ks-btn{border:1px solid var(--line,#ddd);background:var(--card,var(--bg,#fff));color:inherit;min-height:46px;border-radius:12px;padding:0 14px;font:inherit;font-weight:700;cursor:pointer;margin:4px 6px 4px 0}
.ks-pri{border:0;background:var(--lead,#0b7a4f);color:var(--lead-ink,#fff)}
.ks-dan{color:var(--warn,#c62828)}
.ks-in{width:100%;height:48px;border:1px solid var(--line,#ddd);border-radius:12px;padding:0 12px;font:inherit;font-size:16px;background:var(--card,var(--bg,#fff));color:inherit}
.ks-code{width:100%;height:140px;border:1px solid var(--line,#ddd);border-radius:12px;padding:8px;font:12px/1.4 ui-monospace,Menlo,monospace;background:var(--soft,#f4f4f4);color:inherit}
.ks-ol{margin:0;padding-left:1.4em}.ks-ol li{margin:0 0 10px}
.ks-st{border-radius:12px;padding:10px 12px;font-weight:700;background:var(--soft,#f4f4f4);margin-bottom:12px}
.ks-st.ok{background:var(--leadsoft,#e3f3ea);color:var(--lead,#0b7a4f)}.ks-st.ng{background:var(--warnsoft,#fde8e8);color:var(--warn,#c62828)}
.ks-warn{border-radius:12px;padding:10px 12px;background:var(--sunsoft,var(--ambersoft,#fff1d6));color:var(--amber,#8a5200);font-size:13px;font-weight:700;margin:8px 0}
.ks-lbl{display:block;font-size:13px;font-weight:700;color:var(--sub,#666);margin:10px 0 4px}`;
function ensureCss(){if(document.getElementById('ks-css'))return;const s=document.createElement('style');s.id='ks-css';s.textContent=css;document.head.appendChild(s)}
function close(){const e=document.getElementById('ks-layer');if(e)e.remove()}
function sheet(title,html,bind){
  ensureCss();close();const d=document.createElement('div');d.id='ks-layer';
  d.innerHTML=`<div class="ks-scrim"><div class="ks-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="ks-h"><h3>${esc(title)}</h3><button class="ks-x" data-ksx aria-label="閉じる">×</button></div><div class="ks-b">${html}</div></div></div>`;
  document.body.appendChild(d);const s=d.querySelector('.ks-scrim');
  s.addEventListener('click',e=>{if(e.target===s||e.target.closest('[data-ksx]'))close()});bind&&bind(s);
}
async function copy(t,btn){try{await navigator.clipboard.writeText(t)}catch(e){const ta=document.createElement('textarea');ta.value=t;document.body.appendChild(ta);ta.select();try{document.execCommand('copy')}catch(x){}ta.remove()}
  if(btn){const o=btn.textContent;btn.textContent='コピーしました';setTimeout(()=>btn.textContent=o,1600)}}
function open(view){
  if(isOn()&&view!=='setup')return openOn();
  const c=conf();const key=view==='setup'&&c.key?newKey():(c.pendingKey||newKey());
  if(!c.pendingKey||view==='setup'){c.pendingKey=key;setConf(c)}
  sheet('職場で共有する',`
   <p class="ks-p">ナレッジ・キャラクター設定・判断基準・相談記録を、職員みんなの端末で同じにします。ひなたとの会話は各自の端末だけに残ります。</p>
   <div class="ks-box"><h4>管理者の方：共有を始める（はじめの1回だけ・パソコンで）</h4>
    <ol class="ks-ol">
     <li>法人のGoogleアカウントで <b>script.google.com</b> を開き、「新しいプロジェクト」を押します。</li>
     <li>はじめから入っている文字をすべて消し、下の「コードをコピー」で貼り付けて保存します（合言葉は入っています）。<br><textarea class="ks-code" readonly id="ksCode">${esc(scriptCode(key))}</textarea><br><button class="ks-btn" id="ksCopy">コードをコピー</button></li>
     <li>右上の「デプロイ」→「新しいデプロイ」→ 種類の歯車で「ウェブアプリ」を選びます。<br>「次のユーザーとして実行」は<b>自分</b>、「アクセスできるユーザー」は<b>全員</b>にして「デプロイ」。Googleの確認画面が出たら許可します。</li>
     <li>表示された「ウェブアプリのURL」（…/exec で終わるもの）を下に貼って「接続を確認」を押します。<br>
      <label class="ks-lbl" for="ksUrl">ウェブアプリのURL</label><input class="ks-in" id="ksUrl" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(view==='setup'?c.url||'':'')}" autocomplete="off">
      <button class="ks-btn ks-pri" id="ksTest">接続を確認して共有を始める</button><div id="ksMsg"></div></li>
    </ol>
    <div class="ks-warn">データは、このスクリプトを作ったGoogleアカウントのドライブ「管理職AI_共有データ」フォルダに保存されます。相談記録には利用者名が入ります。法人の個人情報の取り扱い方針に合うアカウントで作ってください。</div>
    ${view==='setup'?'<p class="ks-m">合言葉を変えるときは、スクリプトの中身を上のコードに置き換えて保存し、「デプロイ」→「デプロイを管理」→ 鉛筆マーク →「バージョン：新バージョン」→「デプロイ」。URLは変わりません。そのあと職員を招待し直してください。</p>':''}</div>
   ${view==='setup'?'':`<div class="ks-box"><h4>職員の方：招待リンクから参加</h4><p class="ks-p">管理者から届いた招待リンクを、この端末で開くだけで参加できます。</p>
    <details><summary class="ks-m" style="cursor:pointer">招待リンクを貼り付けて参加する</summary><input class="ks-in" id="ksJoin" placeholder="招待リンクを貼り付け" autocomplete="off" style="margin-top:8px"><button class="ks-btn ks-pri" id="ksJoinBtn">参加する</button><div id="ksJoinMsg"></div></details></div>`}`,s=>{
    const q=x=>s.querySelector(x);
    q('#ksCopy').onclick=e=>copy(q('#ksCode').value,e.target);
    q('#ksTest').onclick=async e=>{const url=q('#ksUrl').value.trim(),m=q('#ksMsg');
      if(!/^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(url)){m.innerHTML='<div class="ks-st ng">URLの形が違います。「…/exec」で終わるウェブアプリのURLを貼ってください（「…/dev」は使えません）。</div>';return}
      e.target.disabled=true;e.target.textContent='確認しています…';
      try{await api({op:'ping'},{url,key});const c2=conf();delete c2.pendingKey;setConf(c2);enable(url,key);openOn('共有を始めました。下の「職員を招待」からリンクを送ってください。')}
      catch(err){m.innerHTML=`<div class="ks-st ng">${esc(err.message)}</div>`;e.target.disabled=false;e.target.textContent='接続を確認して共有を始める'}};
    const jb=q('#ksJoinBtn');if(jb)jb.onclick=()=>{const v=q('#ksJoin').value.trim();const m=v.match(/#join=([\w-]+)/);if(!m){q('#ksJoinMsg').innerHTML='<div class="ks-st ng">招待リンクではないようです。</div>';return}askJoin(m[1])};
  });
}
function openOn(msg){
  const share=!!navigator.share;
  sheet('職場で共有する',`
   ${msg?`<div class="ks-st ok">${esc(msg)}</div>`:''}
   <div class="ks-st ${st.state==='error'?'ng':'ok'}" id="ksStat">${esc(statusText())}</div>
   <button class="ks-btn ks-pri" id="ksNow">今すぐ同期</button>
   <div class="ks-box" style="margin-top:12px"><h4>職員を招待</h4><p class="ks-p">このリンクを職員に送り、各自のスマホで開いてもらうと参加できます。</p>
    <label style="display:flex;gap:8px;align-items:flex-start;margin:6px 0 8px;font-size:14px"><input type="checkbox" id="ksAi" ${ls.get('kaigo-ai-v1',{}).key?'checked':'disabled'} style="width:20px;height:20px;margin-top:2px"><span>AIのAPIキーも一緒に渡す（職員の端末で設定しなくても、すぐひなたが使えます）${ls.get('kaigo-ai-v1',{}).key?'':'<br><span class="ks-m">※ この端末にAPIキーが入っていないため選べません</span>'}</span></label>
    <button class="ks-btn ks-pri" id="ksInv">${share?'招待リンクを送る':'招待リンクをコピー'}</button>${share?'<button class="ks-btn" id="ksInvC">リンクをコピー</button>':''}
    <div class="ks-warn">APIキーを一緒に渡す場合、リンクを知っている人はあなたの請求先でAIを使えます。Claude Console の「Limits」で月の利用上限を決めておいてください。<br>招待リンクを知っている人は、共有の内容を読み書きできます。法人のメールや業務用チャットで送り、個人のSNSには貼らないでください。退職者が出たら「合言葉を変える」で作り直してください。</div></div>
   <div class="ks-box"><h4>そのほか</h4>
    <button class="ks-btn" id="ksRe">合言葉を変える（管理者）</button><button class="ks-btn ks-dan" id="ksOff">この端末の共有をやめる</button>
    <p class="ks-m">共有をやめても、この端末の内容は残ります。</p></div>`,s=>{
    const q=x=>s.querySelector(x);const upd=()=>{const e=q('#ksStat');if(e){e.textContent=statusText();e.className='ks-st '+(st.state==='error'?'ng':'ok')}};
    subs.push(upd);
    q('#ksNow').onclick=()=>sync();
    const withAi=()=>{const c=q('#ksAi');return !!(c&&c.checked)};
    q('#ksInv').onclick=async e=>{const link=inviteLink(withAi());if(share){try{await navigator.share({title:'管理職AI 職場の共有への招待',text:'このリンクを開くと、職場の管理職AIに参加できます。',url:link})}catch(x){}}else copy(link,e.target)};
    const ic=q('#ksInvC');if(ic)ic.onclick=e=>copy(inviteLink(withAi()),e.target);
    q('#ksRe').onclick=()=>open('setup');
    const off=q('#ksOff');off.onclick=()=>{if(!off.dataset.armed){off.dataset.armed='1';off.textContent='もう一度押すと共有をやめます';return}setConf({});setQueue([]);st.state='off';notify();close()};
  });
}
function askJoin(token){
  let j;try{j=JSON.parse(unb64(token))}catch(e){return}
  if(!j||!j.u||!j.k)return;
  sheet('職場の共有に参加しますか？',`<p class="ks-p">参加すると、ナレッジ・判断基準・相談記録が職場のみんなと同じになります（新しく更新されたほうが残ります）。${j.a?'AIの設定も一緒に入ります。':''}</p>
   <div class="ks-st" id="ksJ">接続を確認しています…</div><button class="ks-btn ks-pri" id="ksYes" disabled>参加する</button><button class="ks-btn" data-ksx>やめる</button>`,async s=>{
    const q=x=>s.querySelector(x);
    try{await api({op:'ping'},{url:j.u,key:j.k});q('#ksJ').textContent='職場の共有につながりました。';q('#ksJ').className='ks-st ok';q('#ksYes').disabled=false}
    catch(e){q('#ksJ').textContent=e.message;q('#ksJ').className='ks-st ng'}
    q('#ksYes').onclick=()=>{if(j.a)ls.set('kaigo-ai-v1',{key:j.a,model:j.m||'claude-opus-5-5'});enable(j.u,j.k);openOn('参加しました。これからは職場の内容と自動で同期します。')};
  });
}
function register(adapter){
  A=adapter;
  const m=location.hash.match(/^#join=([\w-]+)/);
  if(m){history.replaceState(null,'',location.href.replace(/#.*$/,''));setTimeout(()=>askJoin(m[1]),0)}
  if(isOn()){st.state='ok';sync()}
  setInterval(()=>{if(document.visibilityState==='visible')sync()},60000);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')sync()});
  window.addEventListener('online',()=>sync());
}
window.KSync={register,put,sync,open,isOn,statusText,onStatus:f=>subs.push(f)};
})();
