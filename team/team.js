/* The team page (/team): onboarding for new account managers (2026-12-11).
 *
 * Staff only, with the SyncView sign-in itself: if this browser is signed in to SyncView, the
 * key is checked with the key-verify function and the page draws at once. If not, the visitor
 * goes to SyncView's own sign-in (name dropdown and key), which brings them back here
 * (_syncviewReturnAfterSignIn in src/index). Any staff role (admin, smm, creative) is let in.
 * The onboarding video and the screenshots come from a private bucket through team-media, never from the site.
 */
(function () {
  'use strict';
  var VERIFY_URL = 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/key-verify';
  var MEDIA_URL = 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/team-media'; // short-lived links to the private video and screenshots
  var APP_KEY = 'syncview_staff_identity_v1'; // written by the SyncView app when someone signs in there
  var root = document.getElementById('teamRoot');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  function readStored() {
    var names = [APP_KEY];
    for (var i = 0; i < names.length; i++) {
      try {
        var v = JSON.parse(localStorage.getItem(names[i]) || 'null');
        if (v && v.key && v.member && (v.member.id || v.member.name)) return v;
      } catch (e) {}
    }
    return null;
  }

  function verify(candidate) {
    var member = candidate.member.id ? { id: candidate.member.id } : { name: candidate.member.name };
    return fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Syncview-Key': String(candidate.key) },
      body: JSON.stringify({ surface: 'team', member: member })
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (r.status === 401) { var e = new Error('That key does not match that name.'); e.code = 'refused'; throw e; }
        if (!r.ok || !j || j.ok !== true || !j.member) throw new Error('Could not check the key right now. Try again in a moment.');
        return { key: String(candidate.key), role: String(j.role || ''), member: { id: String(j.member.id), name: String(j.member.name) } };
      });
    });
  }

  /* Not signed in (or the key no longer works): sign in on SyncView itself, which sends the person back here. */
  function toSignIn() {
    try { sessionStorage.setItem('syncview_after_signin', JSON.stringify({ to: '/team/', at: Date.now() })); } catch (e) {}
    location.replace('/');
  }

  function problem(message) {
    root.innerHTML = '<div class="gate"><div><p class="err" role="alert">' + esc(message) + '</p>' +
      '<button type="button" id="teamRetry">Try again</button></div></div>';
    root.querySelector('#teamRetry').addEventListener('click', function () { location.reload(); });
  }

  /* The video and the app screenshots are never in the site or the repository: the server hands
     short-lived links to them only to a staff key. */
  function loadMedia(identity) {
    var pics = [].slice.call(document.querySelectorAll('img[data-pic]'));
    var want = pics.map(function (i) { return i.getAttribute('data-pic'); });
    fetch(MEDIA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Syncview-Key': identity.key },
      body: JSON.stringify({ pictures: want })
    }).then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok || !j || !j.ok) throw new Error('no links'); return j; }); })
      .then(function (j) {
        var v = document.getElementById('teamVideo');
        if (v && j.video) v.src = j.video;
        pics.forEach(function (i) { var u = j.pictures && j.pictures[i.getAttribute('data-pic')]; if (u) i.src = u; });
      }, function () {
        var v = document.getElementById('teamVideo');
        if (v) v.insertAdjacentHTML('afterend', '<p class="ctl">The video and pictures could not load right now. Reload the page to try again.</p>');
      });
  }

  function draw(identity) {
    root.innerHTML = '';
    root.appendChild(document.getElementById('teamPage').content.cloneNode(true));
    render();
    loadMedia(identity);
    if (location.hash) { var d = document.querySelector(location.hash.replace(/[^#\w-]/g, '')); if (d && d.tagName === 'DETAILS') { d.open = true; d.scrollIntoView(); } }
  }

  /* The handoff page's own script, unchanged except for the image addresses. */
  function render() {
const B=[
['How a post is made','','From plan to posted','Kasper writes the filming plan with the client. A videographer films it. You create the cards. The video and thumbnail get made by an editor, by you with Claude, or by our bot. You write the caption. Then you review, Alfred (our review bot) reviews, Kasper reviews, and the client reviews. Changes loop back until it is approved, then it is scheduled and posted.','flow'],
['Who’s who','','Three people to know','For anyone else on the team, ask SyncMate.','ppl'],
['Talking to clients','Slack','Talk in the group channel','Most clients are on US Pacific time. Use the group channel so Kasper sees it. Private messages only for noisy things, like a login, then leave a short note in the group.','slackA'],
['Talking to clients','','Answer every day','Answer clients in the morning, during the day and at night.',''],
['SyncView','Today','Everything lives in SyncView','syncview.synchrosocial.com. Today shows what is happening with your clients. The dropdown at the top picks a client, and it stays picked on every tab.','today'],
['SyncView','Calendar','The calendar','The screen you will use most. Each card is one post: thumbnail, date, video and caption.','cal'],
['SyncView','Calendar','Preview and notes','The play button, or Notes, opens the video with comments on the right.','notes',[1065.1,353.5,466.4,387.6]],
['SyncView','Calendar','The card’s files','The folder button opens the filming plan, raw footage, Frame folder, thumbnail file and thumbnail folder.','files',[914.5,335.5,646.4,314.2]],
['SyncView','Calendar','The toolbar','Notify client sends the client a Slack message that cards are waiting. Status hides posted cards. Hover a card to Copy link to card when you need to show Sidney a problem.','tbar',[715.6,523.2,153.3,33.1]],
['SyncView','Calendar','Every part has a status','Video, thumbnail and caption each have their own. Click one to change it, or use Set all to for all three.','card',[789.7,847.9,340.5,43.5]],
['SyncView','Calendar','The order','In progress, your approval, Alfred review, Kasper, client, approved, scheduled, posted. Any change request goes to Tweaks needed.','setall',[748.6,111.8,439.7,685.4]],
['SyncView','Calendar','Tweaks loop back','Feedback shows in the notes. When the fix is in and checked, press Mark done and choose where it goes next. Clients can edit captions themselves.','dlg',[404.9,287.1,1109.7,498.1]],
['SyncView','Calendar','Share with client','Three dots, top right, then Share with client. That is the link you send. They only act on what waits for them.','kebab',[1229.5,285.1,357.9,68.7]],
['SyncView','Calendar','Client credentials','Same menu. Their logins live here, and you manage them here.','kebab',[1229.5,550.8,357.9,61.5]],
['Creating posts','Calendar','When a client runs low','Make sure Kasper is on the next filming plan, then find a shoot date with the client and the videographer.',''],
['Creating posts','Calendar','The plus card','At the end of the calendar.','plus',[1411.5,495.8,91.6,98.2]],
['Creating posts','Calendar','Create post','Video and thumbnail, thumbnail only (like a carousel), or video only. Make one card per script in the raw files. Set the editor and designer to not assigned if you do it yourself. Start a new batch or add to one.','create',[629.6,83.6,660.4,914]],
['Creating posts','Calendar','Batch description','Write the batch instructions right in Create post, if you do not want to write them in SyncLinear.','create2'],
['Creating posts','Submit','The Submit tab','An upload link that creates the cards for you. If a videographer sends messy files, send them the start page: syncview.synchrosocial.com/start. Ideally one folder per video: main camera, side camera, audio.','submit',[604.7,174.8,709.6,438.3]],
['Creating posts','Start page','How footage should be organized','One folder per script, with Main Camera, Side Camera and Audio inside. Send videographers this guide from the start page, or give it to Claude to sort the raw files for you.','startpg'],
['SyncLinear','SyncLinear','Where editors and designers work','Each batch holds every video and thumbnail as sub issues, and each pair is one card. Status and the final file sync back to the card.','parent',[554.3,460.3,809.7,528.3]],
['SyncLinear','Calendar','The bridge on every card','Buttons on the card open its SyncLinear video and thumbnail batch. Hover them to see who is assigned and when it is due.','hov'],
['SyncLinear','SyncLinear','Batch instructions','Write where the raw files are, the Frame folder, and anything the editor should know.','sub',[247.5,398.4,1423.2,125]],
['SyncLinear','SyncLinear','Feedback in one place','Each post shows the tweaks from you, Kasper and the client.','subfb'],
['Dates','Workload','Two dates per post','Due date is when it posts. Plan date is when it gets worked on. Both are automatic and show as small icons.','workload',[261.7,517.7,1396.4,484.8]],
['Dates','Workload','Pin a plan date','Scroll to the Workload calendar to pin a date by hand, and it will not move. A passed plan date shows as carried over.','workcal4'],
['Trial reels','Calendar','Test the hook first','Versions with different hooks, shown first to people who do not follow the client. The video must be approved first.','trialcard'],
['Trial reels','Calendar','Make them','Turn trials on from the trial icon on the card, then open the Trial menu and Make trial reels. The bot makes as many versions as you choose and posts in the Trial Reels Slack channel.','trial',[570.2,892.1,808.2,113.6]],
['Trial reels','Calendar','Run the trial','You upload the versions yourself, then press Start trial in SyncView so you can pick a winner. Goes to the feed posts the winner; Trial only never does.','trial',[570.2,704.7,808.2,68.2]],
['Logins and posting','Slack','Start logins early','Find a time you are both online, because the client sends codes live. Same for every client you take over.','slackD'],
['Logins and posting','Post','Connect accounts in Post for Me','Log in with the house email, open Social media accounts, and connect TikTok Business, plus Instagram or Facebook if they want them. Tell Sidney when done.','pfm1'],
['Logins and posting','Post for Me','Pick the platform','Connect account, then choose TikTok Business, Instagram, Facebook or another platform.','pfm2'],
['Logins and posting','Post','The Post tab','Pick the client and the card: caption, video and thumbnail load in, ready to schedule, carousels too. TikTok thumbnails still need a phone. Ask the team which way they post today.','post',[412,156,752,125]],
['Logins and posting','','Exact dates','Every approved post goes on the calendar on the exact day it is posted.',''],
['SyncMate and Claude','Claude','Your assistant in Claude','Use the Claude desktop app with the Synchro Claude team account. SyncMate knows the handbook, every client’s brain and the editing rules.','claudeA'],
['SyncMate and Claude','Claude','Introduce yourself','Tell it which clients are yours and share anything worth remembering. You can also edit videos with Claude there.','claudeB'],
['SyncMate and Claude','Claude','Install your routine','Ask SyncMate to install the account manager SOP. It sets up your daily checks.','claudeC'],
['A new client','Slack','Two channels appear','A private one with the client and a creative one for the team, with the onboarding form.','slackC'],
['A new client','Slack','Say hello','Introduce yourself, send the start page, and sort out logins right away.',''],
['A new client','Samples','Make samples','About thirty seconds of their footage, three video samples and three thumbnail samples, kept separate. Kasper approves first, then share them with the client.','samples',[1356.4,86.9,125.3,38.6]],
['A new client','','Get ready to film','Ask Kasper who films and about the scripts, agree on the shooting style, and book the shoot.',''],
['Your first week','','Start with a call with Sidney','Ask Kasper or Sidney for a buddy for the week. Explore SyncView, talk to SyncMate as much as you can, and ask questions.','a4']];

const LAY={flow:`<div class="flow">${['Filming plan','→','Filmed','→','Edited','→','You review','→','Kasper','→','Client','→','Posted'].map(x=>`<span>${x}</span>`).join('')}</div>`,
ppl:`<div class="ppl"><div><b>Kasper</b><span>Founder. Sales calls, filming plans, approves all content</span></div><div><b>Sidney</b><span>All the internal systems</span></div><div><b>You</b><span>Plan, book shoots, review, post, talk to clients</span></div></div>`};
const V4=['hov','create2','startpg','workcal4','pfm1','pfm2','trialcard'];
const pct=r=>`left:${r[0]/19.2}%;top:${r[1]/10.8}%;width:${r[2]/19.2}%;height:${r[3]/10.8}%`;
const groups=[];B.forEach(b=>{let g=groups[groups.length-1];if(!g||g.t!==b[0]){g={t:b[0],items:[]};groups.push(g)}g.items.push(b)});
const COL=['#7c3aed','#a63ad6','#d94a9a','#f26b4a','#f59a2c','#e8b923','#a7c43a','#5cb85c','#2fae6a','#1fa35c','#16994f'];
const M=b=>{const k=b[4],r=b[5];const pic=LAY[k]||(k?`<div class="pic"><img ${k==='a4'?'src="/team/s/a4.jpg"':`data-pic="${V4.includes(k)?'v4':'v3'}/${k.replace('workcal4','workcal')}.jpg"`} alt="${b[2]}" loading="lazy">${r?`<div class="hl" style="${pct(r)}"></div>`:''}</div>`:'');
 return `<div class="m"><button class="srail" aria-label="Fold this step"></button>${b[1]?`<span class="tab">${b[1]}</span>`:''}<h3>${b[2]}</h3><p>${b[3]}</p>${pic}</div>`};
const n=groups.length,col=i=>COL[Math.round(i/(n-1)*(COL.length-1))];
document.getElementById('menu').innerHTML=groups.map((g,i)=>`<a href="#c${i}"><i style="background:${col(i)}"></i>${g.t}</a>`).join('');
document.getElementById('chs').innerHTML=groups.map((g,i)=>`<details class="ch" id="c${i}" style="--c:${col(i)};--c2:${col(Math.min(i+1,n-1))}"><summary><span class="dot">${i+1}</span><h2>${g.t}</h2><span class="chev"></span></summary><button class="rail" aria-label="Collapse ${g.t}"></button>${g.items.map(M).join('')}</details>`).join('');
const all=o=>document.querySelectorAll('.ch').forEach(d=>d.open=o);
document.getElementById('ex').onclick=()=>all(true);document.getElementById('co').onclick=()=>all(false);
document.getElementById('outer').onclick=()=>{const o=[...document.querySelectorAll('.ch')].some(d=>d.open);all(!o)};
document.getElementById('chs').addEventListener('click',e=>{const sr=e.target.closest('.srail')||(e.target.matches('.m h3')&&e.target);if(sr){sr.closest('.m').classList.toggle('shut');return}const r=e.target.closest('.rail');if(r){const d=r.closest('.ch');d.open=false;d.scrollIntoView({block:'nearest'})}});
document.getElementById('menu').addEventListener('click',e=>{const a=e.target.closest('a');if(a){const d=document.querySelector(a.getAttribute('href'));if(d)d.open=true}});
  }

  var stored = readStored();
  if (!stored) { toSignIn(); return; }
  verify(stored).then(function (identity) { draw(identity); }, function (err) {
    if (err.code === 'refused') toSignIn();
    else problem(err.message);
  });
})();
