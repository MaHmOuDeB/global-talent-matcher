/* Pure helpers for the optional "second opinion from an AI". No DOM. Plain ES5, ASCII only.
   Loaded after match.js. Also runs in Node (module.exports at the bottom). */

/* ---------- removing contact details from the CV text ---------- */
function redactContacts(text){
  var s = String(text == null ? '' : text);
  /* e-mail addresses */
  s = s.replace(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/g, '[email removed]');
  /* links: with a scheme or www, or a bare domain followed by a path (linkedin.com/in/x, github.com/x) */
  s = s.replace(/\b(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>"')\]]+/gi, '[link removed]');
  s = s.replace(/\b(?:[a-z0-9\-]+\.)+(?:com|org|net|io|de|dev|me|co|eu|app|ai|info|xyz|page|site)\/[^\s<>"')\]]*/gi, '[link removed]');
  /* phone numbers: 8 to 15 digits with spaces, dots, dashes or brackets between them.
     A run that looks like a date or a range of years (2019 - 2021, 03.2019 - 05.2021) is kept. */
  s = s.replace(/(?:\+|\b00)?\(?\d[\d ().\/\-\u2013]{6,}\d/g, function(m){
    var digits = m.replace(/\D/g, '').length;
    if(digits < 8 || digits > 15) return m;
    if(/^(?:\+|00)/.test(m)) return '[phone removed]';
    var tokens = m.split(/[^0-9]+/).filter(Boolean), i;
    for(i = 0; i < tokens.length; i++){
      if(/^(?:19|20)\d\d$/.test(tokens[i])) return m;
    }
    return '[phone removed]';
  });
  return s;
}

/* ---------- the prompt ---------- */
function aiCompactRole(l){
  var skills = l.skills || [];
  return {
    id: String(l.id),
    title: l.title || '',
    company: l.company || '',
    country: l.country || '',
    type: l.type || '',
    requiredSkills: skills.filter(function(x){ return x && x.req; }).map(function(x){ return x.name; }),
    preferredSkills: skills.filter(function(x){ return x && !x.req; }).map(function(x){ return x.name; }),
    backgrounds: (l.backgrounds || []).map(function(b){ return b.name + (b.req ? ' (required)' : ''); }),
    languages: (l.languages || []).map(function(x){ return x.name + (x.req ? ' (required)' : ''); }),
    about: String(l.description || '').replace(/\s+/g, ' ').slice(0, 300)
  };
}

function buildAiPrompt(cvText, roles){
  var list = (roles || []).map(function(l){ return JSON.stringify(aiCompactRole(l)); });
  var cv = String(cvText == null ? '' : cvText).slice(0, 15000);
  return 'You are helping a candidate choose internships. Below are the candidate\'s CV and a list of internship roles.\n' +
    'TASK: for EVERY role in the list, judge how well the candidate fits it professionally: skills, experience, field and level.\n' +
    'Use only facts that are in the CV; do not invent experience. Judge professional fit only (ignore age, gender, nationality and other personal traits).\n' +
    'The CV may be written in German or another language: read it in that language, but write your answer in English.\n' +
    '\n' +
    'ANSWER FORMAT: reply with ONLY a JSON array, no other text before or after it, and no markdown. One object per role, using the same id as in the list (as a string), in exactly this form:\n' +
    '[{"id":"123","score":72,"why":"max 20 words on the strongest match","gap":"max 15 words on the main gap, or empty"}]\n' +
    'score is an integer from 0 to 100 (90 or more = excellent fit, 70 to 89 = strong, 45 to 69 = possible, below 45 = stretch).\n' +
    '\n' +
    'CV:\n"""\n' + cv + '\n"""\n\n' +
    'ROLES (' + list.length + ', one JSON object per line):\n[\n' + list.join(',\n') + '\n]\n';
}

/* ---------- reading the answer ---------- */
function aiNormQuotes(s){
  return String(s)
    .replace(/[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
    .replace(/[\u00A0\u200B\u200C\u200D\uFEFF]/g, ' ');
}
function aiTidyJson(s){
  return s.replace(/[\u0000-\u001F]+/g, ' ').replace(/,\s*([\]}])/g, '$1');
}
function aiTryParse(s){
  try{ return {v: JSON.parse(aiTidyJson(s))}; }catch(e){ return null; }
}
function aiCleanText(v, max){
  if(v == null) return '';
  if(Object.prototype.toString.call(v) === '[object Array]') v = v.join('; ');
  else if(typeof v === 'object') return '';
  var s = String(v).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
  if(s.length > max) s = s.slice(0, max - 3).replace(/\s+\S*$/, '') + '...';
  return s;
}
function aiScore(v){
  if(v == null || typeof v === 'object') return null;
  var m = String(v).match(/-?\d+(?:[.,]\d+)?/);
  if(!m) return null;
  var n = parseFloat(m[0].replace(',', '.'));
  if(!isFinite(n)) return null;
  if(n > 0 && n < 1) n = n * 100;
  n = Math.round(n);
  return Math.max(0, Math.min(100, n));
}
function aiId(o){
  var v = o.id != null ? o.id : (o.ID != null ? o.ID : (o.Id != null ? o.Id : (o.role_id != null ? o.role_id : (o.listing_id != null ? o.listing_id : o.job_id))));
  if(v == null || typeof v === 'object') return null;
  var s = String(v).trim().replace(/^#/, '');
  return s ? s : null;
}
function aiFirst(o, keys){
  for(var i = 0; i < keys.length; i++){ if(o[keys[i]] != null) return o[keys[i]]; }
  return null;
}
function aiObjects(v){
  var isArr = function(x){ return Object.prototype.toString.call(x) === '[object Array]'; };
  var isObj = function(x){ return x && typeof x === 'object' && !isArr(x); };
  var out = [], k, i;
  if(isArr(v)){
    for(i = 0; i < v.length; i++){ if(isObj(v[i])) out.push(v[i]); }
    return out;
  }
  if(!isObj(v)) return out;
  if(aiId(v) != null && aiFirst(v, ['score', 'fit', 'rating', 'match']) != null) return [v];
  var pref = ['results', 'scores', 'roles', 'items', 'ratings', 'listings', 'answer', 'data', 'output'];
  for(i = 0; i < pref.length; i++){
    if(isArr(v[pref[i]])) return aiObjects(v[pref[i]]);
  }
  for(k in v){ if(Object.prototype.hasOwnProperty.call(v, k) && isArr(v[k])){ var r = aiObjects(v[k]); if(r.length) return r; } }
  /* a map keyed by id: {"123":{"score":70,...}} or {"123":70} */
  for(k in v){
    if(!Object.prototype.hasOwnProperty.call(v, k)) continue;
    var x = v[k];
    if(isObj(x)){ var c = {}, kk; for(kk in x){ if(Object.prototype.hasOwnProperty.call(x, kk)) c[kk] = x[kk]; } if(aiId(c) == null) c.id = k; out.push(c); }
    else if(x != null && typeof x !== 'object' && /^[A-Za-z0-9_\-]+$/.test(k)) out.push({id: k, score: x});
  }
  return out;
}
function aiChunkScan(s){
  var out = [], re = /\{[^{}]*\}/g, m;
  while((m = re.exec(s))){
    var chunk = m[0], p = aiTryParse(chunk);
    if(p && p.v && typeof p.v === 'object'){ out.push(p.v); continue; }
    var id = chunk.match(/["']?\bid["']?\s*[:=]\s*["']?([A-Za-z0-9_\-]+)/i);
    var sc = chunk.match(/["']?\bscore["']?\s*[:=]\s*["']?(-?\d+(?:\.\d+)?)/i);
    if(!id || !sc) continue;
    var why = chunk.match(/["']?\bwhy["']?\s*[:=]\s*["']([^"]*)["']/i);
    var gap = chunk.match(/["']?\bgap["']?\s*[:=]\s*["']([^"]*)["']/i);
    out.push({id: id[1], score: sc[1], why: why ? why[1] : '', gap: gap ? gap[1] : ''});
  }
  return out;
}

/* parseAiAnswer(text, validIds) -> {ok, items:[{id,score,why,gap}], read, total, ignored, message}
   validIds: array of ids (strings or numbers). Items for other ids are ignored. */
function parseAiAnswer(text, validIds){
  var valid = {}, total = 0, i;
  (validIds || []).forEach(function(x){ var k = String(x); if(!valid[k]){ valid[k] = 1; total++; } });
  var s = aiNormQuotes(text == null ? '' : text).replace(/```[A-Za-z0-9_\-]*/g, ' ').trim();
  var objs = [], p;
  if(s){
    p = aiTryParse(s);
    if(p) objs = aiObjects(p.v);
    if(!objs.length){
      var a = s.search(/\[\s*\{/), z = s.lastIndexOf(']');
      if(a >= 0 && z > a){ p = aiTryParse(s.slice(a, z + 1)); if(p) objs = aiObjects(p.v); }
    }
    if(!objs.length){
      var b = s.indexOf('{'), y = s.lastIndexOf('}');
      if(b >= 0 && y > b){ p = aiTryParse(s.slice(b, y + 1)); if(p) objs = aiObjects(p.v); }
    }
    if(!objs.length) objs = aiChunkScan(s);
  }
  var byId = {}, order = [], ignored = 0, seen = 0;
  for(i = 0; i < objs.length; i++){
    var o = objs[i], id = aiId(o), sc = aiScore(aiFirst(o, ['score', 'fit', 'rating', 'match']));
    if(id == null || sc == null) continue;
    seen++;
    if(!valid[id]){ ignored++; continue; }
    if(!byId[id]) order.push(id);
    byId[id] = {
      id: id, score: sc,
      why: aiCleanText(aiFirst(o, ['why', 'reason', 'rationale', 'explanation']), 200),
      gap: aiCleanText(aiFirst(o, ['gap', 'gaps', 'risk', 'weakness']), 150)
    };
  }
  var items = order.map(function(k){ return byId[k]; });
  var res = {ok: items.length > 0, items: items, read: items.length, total: total, ignored: ignored, message: ''};
  if(!seen){
    res.message = 'No scores found in that answer. Paste the AI\'s whole reply: it should be a list like [{"id":"123","score":72,"why":"...","gap":"..."}].';
  } else if(!items.length){
    res.message = 'Found ' + seen + ' score' + (seen === 1 ? '' : 's') + ', but none for the roles in the prompt. Check that the AI answered the prompt copied from this page.';
  } else {
    res.message = 'Read ' + items.length + ' of ' + total + ' roles.';
    if(ignored) res.message += ' ' + ignored + ' entr' + (ignored === 1 ? 'y' : 'ies') + ' with unknown ids ' + (ignored === 1 ? 'was' : 'were') + ' ignored.';
    if(items.length < total) res.message += ' Roles the AI left out keep their keyword score.';
  }
  return res;
}

if(typeof module !== 'undefined' && module.exports){
  module.exports = {redactContacts: redactContacts, buildAiPrompt: buildAiPrompt, parseAiAnswer: parseAiAnswer};
}
