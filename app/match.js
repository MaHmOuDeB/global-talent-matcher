/* Global Talent Matcher: constants, text helpers, matching and limits. No DOM access here,
   so this file also runs in Node for the ranking tests (tools/eval). */
/* ---------- constants ---------- */
var PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
var MAMMOTH_URL = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js';
var PDF_WORKER = 'pdf.worker.min.js';
var PAGE_SIZE = 50;
var CLAUDE_TOP = 30;
var CLAUDE_BATCH = 10;

/* Approximate EUR per 1 unit of currency. Rough guide only. */
var EUR_RATES = {EUR:1,USD:0.92,GBP:1.17,CHF:1.06,HUF:0.0026,PLN:0.23,CZK:0.040,RON:0.20,BGN:0.51,RSD:0.0085,UAH:0.022,TRY:0.027,
  SEK:0.088,NOK:0.086,DKK:0.134,ISK:0.0067,EGP:0.019,MAD:0.092,TND:0.30,DZD:0.007,KES:0.007,NGN:0.0006,GHS:0.07,ZAR:0.05,
  AED:0.25,SAR:0.245,QAR:0.25,JOD:1.3,ILS:0.25,INR:0.011,PKR:0.0033,BDT:0.0077,LKR:0.003,NPR:0.0069,
  BRL:0.17,MXN:0.050,COP:0.00022,ARS:0.001,CLP:0.00098,PEN:0.25,JPY:0.0060,CNY:0.127,KRW:0.00067,TWD:0.029,HKD:0.118,
  THB:0.026,VND:0.000037,IDR:0.000057,MYR:0.21,PHP:0.016,SGD:0.69,AUD:0.60,CAD:0.67,NZD:0.55,KZT:0.0018,GEL:0.34};
var PERIOD_TO_MONTH = [[/month/i,1],[/year|annum|annual/i,1/12],[/week/i,52/12],[/day/i,21.7],[/hour/i,160]];

/* Groups of equivalent terms (lowercase). Names found in the data are added on top of these. */
var SYNONYM_GROUPS = [
  ['power bi','powerbi','microsoft power bi','ms power bi'],
  ['a/b test','a/b testing','a/b tests','ab testing','experimentation'],
  ['ms excel','microsoft excel','excel'],
  ['ms office','microsoft office','office 365','microsoft 365'],
  ['powerpoint','ms powerpoint','microsoft powerpoint'],
  ['sql','mysql','postgresql','sql server','t-sql'],
  ['data analysis','data analytics','analytics'],
  ['data visualization','data visualisation','dashboards','dashboarding'],
  ['machine learning','ml'],
  ['artificial intelligence','ai'],
  ['project management','project coordination'],
  ['social media','social media marketing','social media management'],
  ['communication','communication skills'],
  ['problem solving','problem-solving'],
  ['teamwork','team work','team player','collaboration'],
  ['customer service','client servicing','customer support','client service'],
  ['market research','marketing research'],
  ['javascript','js'],
  ['python','python programming'],
  ['html','html5'],['css','css3'],
  ['digital marketing','online marketing'],
  ['seo','search engine optimization','search engine optimisation'],
  ['human resources','hr'],
  ['business intelligence','bi'],
  ['statistics','statistical analysis','stats'],
  ['ux','ui/ux','ux design','ui design','user experience'],
  ['content creation','content writing','copywriting']
];

var STOP = new Set(('about above after again also among because been before being between both cannot could does doing during each from have having here '+
  'into just like make many more most much must only other over same should some such than that their them then there these they this those through '+
  'under very want were what when where which while will with within without would your you the and for are our any all can has not but who how '+
  'intern internship role team work working company candidate candidates responsible responsibilities ability skills skill good strong including include '+
  'support provide providing ensure etc well new help using use used based related general various daily across plus').split(/\s+/));

var SAMPLE_CV = [
'EXAMPLE CANDIDATE (fictional sample)',
'Junior Data Analyst | Berlin, Germany',
'',
'SUMMARY',
'Junior data analyst with an MSc in Statistics and one year of internship experience in e-commerce analytics. Builds dashboards, cleans messy data and explains results to non-technical colleagues.',
'',
'EXPERIENCE',
'Data Analyst Intern, Northwind Retail (fictional), 2025-2026',
'- Wrote SQL queries on PostgreSQL to build weekly sales reports used by the marketing team.',
'- Built a Power BI dashboard tracking conversion and return rates; replaced three manual Excel reports.',
'- Designed and analysed an A/B test on the checkout page using Python (pandas, scipy).',
'- Presented findings to the head of marketing; documented data definitions.',
'',
'Student Assistant, Statistics Department, 2024-2025',
'- Ran regression and hypothesis tests in R and Python for a survey study with 1,200 respondents.',
'- Taught weekly tutorials on statistics for 25 first-year students.',
'',
'PROJECTS',
'- Customer churn model (Python, scikit-learn, machine learning): logistic regression and random forest on public telecom data.',
'- Data visualization of city bike usage in Tableau.',
'',
'EDUCATION',
'MSc Statistics, Example University, 2023-2025',
'BSc Mathematics, Example University, 2020-2023',
'',
'SKILLS',
'SQL, Python, R, Excel, Power BI, Tableau, statistics, data analysis, data visualization, A/B testing, Git, communication, teamwork, problem solving',
'',
'LANGUAGES',
'English (fluent), German (B1), French (basic)'
].join('\n');

/* ---------- pure helpers ---------- */
/* Some PDF fonts (for example Inter with an alternate "a") have glyphs that pdf.js cannot map back to
   a letter; they come out as private-use characters (U+E000-U+F8FF). For each such character, try
   every letter and keep the one that turns the most words containing it into known words. */
var COMMON_WORDS = ('the and for with that this from have was were are has had not but all any can our out one two new more most work team data analysis analyst marketing management manager business customer project projects research report reports tested built using used based across market markets university master science computer engineering experience skills languages english french german arabic spanish python excel automation campaign campaigns sales national international application applications communication years year page pages agent agents graduate graduated bachelor education trained training interviews approached committee world vision rescue care made language native fluent').split(' ');
var DE_COMMON = ('als auf aus bis da dass den dem des ein eine einem einen er es ich im in ist jahr jahre jahren knapp mehr nach nicht noch oder sich sie so team teams uns unter vom vor was wie wir zu zwischen arbeit analyse daten erstellung entwicklung einf\u00fchrung durchf\u00fchrung auswertung planung umsetzung betreuung unterst\u00fctzung verantwortung aufbau tests markt m\u00e4rkten empfehlungen werkstudent praktikum studium master bachelor sprachen muttersprache verhandlungssicher flie\u00dfend grundkenntnisse anwendungen projekte projekt kunden ergebnisse ergebnis qualit\u00e4t ca').split(' ');

function repairUnknownChars(text, listings){
  var unknown = {};
  for(var i=0;i<text.length;i++){ var c=text.charCodeAt(i); if(c>=0xE000 && c<=0xF8FF) unknown[text[i]]=(unknown[text[i]]||0)+1; }
  var codes = Object.keys(unknown);
  if(!codes.length) return text;
  var vocab = new Set(COMMON_WORDS.concat(DE_STOP, DE_COMMON));
  Object.keys(DE_EN).forEach(function(k){ k.split(' ').forEach(function(w){ if(w) vocab.add(w); }); });
  (listings||[]).forEach(function(l){
    (String(l.title||'')+' '+String(l.description||'')).toLowerCase().split(/[^a-z\u00e4\u00f6\u00fc\u00df]+/).forEach(function(w){ if(w.length>1) vocab.add(w); });
  });
  var letters = 'abcdefghijklmnopqrstuvwxyz\u00e4\u00f6\u00fc\u00df'.split('');
  codes.sort(function(a,b){ return unknown[b]-unknown[a]; }).forEach(function(code){
    var words = text.split(/[\s.,;:()\/"'!?\u2013\u2014-]+/).filter(function(w){ return w.indexOf(code)>=0; });
    var known = function(p){ return p==='' || /^\d+$/.test(p) || vocab.has(p); };
    var best = null, bestScore = 0, second = 0;
    /* ' ' stands for "punctuation": the word splits at the character into known words or numbers. */
    letters.concat([' ']).forEach(function(ch){
      var score = 0;
      words.forEach(function(w){
        var lw = w.toLowerCase();
        if(ch===' '){
          var parts = lw.split(code);
          if(parts.join('')!=='' && parts.every(known)) score++;
        } else {
          var cand = lw.split(code).join(ch);
          if(/^[a-z\u00e4\u00f6\u00fc\u00df]+$/.test(cand) && vocab.has(cand)) score++;
        }
      });
      if(score>bestScore){ second = bestScore; bestScore = score; best = ch; } else if(score>second){ second = score; }
    });
    /* Replace only when one option clearly wins. Punctuation, or no clear winner, becomes a space,
       never a blank-looking symbol. */
    var rep = (best && best!==' ' && bestScore>=3 && bestScore>=2*second) ? best : ' ';
    text = text.split(code).join(rep).replace(/ {2,}/g,' ');
  });
  return text;
}

/* German CV support. Listings are in English, so a German CV gets the English names of the skills,
   fields and languages it mentions added to its matching profile (the CV text shown is unchanged).
   Keys match at a word start, so inflected forms and compounds ("Datenanalysen", "IT-Projektmanagement") count. */
var DE_EN = {
  'datenanalyse':'data analysis','datenauswertung':'data analysis','datenanalytik':'data analytics','datenmanagement':'data management',
  'datenbank':'database management','datenvisualisierung':'data analysis','datenaufbereitung':'data management','datenqualit\u00e4t':'data management',
  'datenwissenschaft':'data science','datenbereinigung':'data management','data mining':'data mining','maschinelles lernen':'machine learning artificial intelligence',
  'k\u00fcnstliche intelligenz':'artificial intelligence','ki':'artificial intelligence','statistik':'statistics','statistische':'statistics',
  'mathematik':'mathematics','informatik':'computer sciences','wirtschaftsinformatik':'computer sciences business administration',
  'softwareentwicklung':'software development and programming software engineering','programmierung':'programming skills software development and programming',
  'programmierkenntnisse':'programming skills','webentwicklung':'web development html css javascript','automatisierung':'automation',
  'betriebswirtschaft':'business administration','bwl':'business administration','volkswirtschaft':'economics','wirtschaftswissenschaft':'economics',
  'marketing':'marketing','onlinemarketing':'digital marketing','online marketing':'digital marketing','digitales marketing':'digital marketing',
  'suchmaschinenoptimierung':'search engine optimization (seo)','inhaltsmarketing':'content marketing','marktforschung':'market research',
  'marktanalyse':'market research','wettbewerbsanalyse':'market research','soziale medien':'social media management','social media':'social media management',
  'vertrieb':'sales','verkauf':'sales','kundenbetreuung':'client servicing','kundenservice':'client servicing','kundenberatung':'client servicing',
  'kundengewinnung':'sales','kundenbindung':'relationship management','beziehungsmanagement':'relationship management','verhandlung':'negotiation',
  'projektmanagement':'project management','projektleitung':'project management','teamleitung':'team management','f\u00fchrung':'leadership',
  'mitarbeiterf\u00fchrung':'team management leadership','personalwesen':'human resources','personalmanagement':'human resources','rekrutierung':'recruiting',
  'personalbeschaffung':'recruiting','schulung':'training','coaching':'coaching','beratung':'consulting','unternehmensberatung':'consulting',
  'strategische planung':'strategic planning','strategie':'strategic planning','finanzen':'finance financial management','finanzwesen':'finance',
  'rechnungswesen':'accounting','buchhaltung':'accounting','controlling':'financial management','risikomanagement':'risk management',
  'logistik':'logistics supply chain management','lieferkette':'supply chain management','einkauf':'supply chain management',
  'forschung':'research','wissenschaftliche':'research','recherche':'research','berichtswesen':'business intelligence','reporting':'business intelligence',
  'gesch\u00e4ftsanalyse':'business intelligence','kommunikation':'communication','pr\u00e4sentation':'presentation skills','teamf\u00e4higkeit':'collaboration',
  'teamarbeit':'collaboration','zusammenarbeit':'collaboration','probleml\u00f6sung':'problem solving','l\u00f6sungsorientiert':'solution orientation problem solving',
  'analytisches denken':'analytical thinking','analytische':'analytical thinking','kritisches denken':'critical thinking','kreativit\u00e4t':'creativity',
  'anpassungsf\u00e4higkeit':'adaptability','flexibilit\u00e4t':'adaptability','zeitmanagement':'time management','organisation':'organisational management',
  'organisationstalent':'organisational management','sorgfalt':'detail oriented','genauigkeit':'detail oriented','belastbarkeit':'handling pressure',
  'eigeninitiative':'self-confidence','veranstaltungsplanung':'event planning','eventmanagement':'event planning','\u00f6ffentlichkeitsarbeit':'public relations',
  'journalismus':'communication & journalism','texterstellung':'writing','redaktion':'writing content strategy','gestaltung':'design graphics and design',
  'grafikdesign':'graphic design graphics and design','bildbearbeitung':'image editing photoshop','videobearbeitung':'adobe premiere pro filming',
  'maschinenbau':'mechanical engineering','elektrotechnik':'electrical engineering','bauingenieurwesen':'civil engineering','wirtschaftsingenieurwesen':'industrial engineering',
  'verfahrenstechnik':'process engineering','fahrzeugtechnik':'automotive engineering','architektur':'architecture','tourismus':'tourism & hotel management',
  'hotellerie':'tourism & hotel management','psychologie':'psychology','soziologie':'sociology','rechtswissenschaft':'law','jura':'law',
  'internationale beziehungen':'international relations','au\u00dfenhandel':'international trade','unterricht':'education language teaching','lehre':'education',
  'p\u00e4dagogik':'education','nachhaltigkeit':'sustainability','gesundheit':'health science','medizin':'medicine','biologie':'biology','chemie':'chemistry',
  'physik':'physics','informationssicherheit':'information security','netzwerksicherheit':'network security','cloud':'cloud computing',
  'agile':'agile development','scrum':'agile development','tabellenkalkulation':'microsoft excel','studium':'education','abschluss':'graduate',
  'softwareentwickler':'software developer','webentwickler':'web developer','entwickler':'developer','fachinformatiker':'it specialist software developer',
  'anwendungsentwicklung':'software development','informatiker':'computer science','ingenieur':'engineer','berater':'consultant','lehrer':'teacher',
  'buchhalter':'accountant','steuerberatung':'tax','steuerrecht':'tax','kaufmann':'business administration','kauffrau':'business administration','assistent':'assistant',
  'personalreferent':'human resources','vertriebsmitarbeiter':'sales representative','verk\u00e4ufer':'sales','gestalter':'designer','designer':'designer',
  'deutsch':'german','englisch':'english','franz\u00f6sisch':'french','spanisch':'spanish','arabisch':'arabic','italienisch':'italian','portugiesisch':'portuguese',
  'russisch':'russian','t\u00fcrkisch':'turkish','chinesisch':'chinese','japanisch':'japanese','niederl\u00e4ndisch':'dutch','polnisch':'polish','rum\u00e4nisch':'romanian'
};
var DE_WHOLE = /^(deutsch|englisch|franz\u00f6sisch|spanisch|arabisch|italienisch|portugiesisch|russisch|t\u00fcrkisch|chinesisch|japanisch|niederl\u00e4ndisch|polnisch|rum\u00e4nisch|ki|bwl|jura|cloud|agile|scrum|lehre|studium|abschluss|chemie|physik|medizin)$/;
var DE_STOP = ['und','mit','der','die','das','f\u00fcr','von','bei','\u00fcber','sowie','zur','zum','einer','eines','durch','erfahrung','kenntnisse','berufserfahrung','ausbildung','sprachkenntnisse','heute'];
function translateGerman(text){
  var n = ' '+normText(text)+' ';
  var hits = 0;
  DE_STOP.forEach(function(w){ var m = n.match(new RegExp(' '+w+' ','g')); if(m) hits += m.length; });
  if(hits < 8) return {de:false, extra:'', terms:0};
  var out = [], terms = 0;
  Object.keys(DE_EN).forEach(function(k){
    var key = normText(k);
    /* Languages and short keys must be whole words ("Deutschland" is not the language German). */
    var end = DE_WHOLE.test(key) ? '(?![a-z\u00e4\u00f6\u00fc\u00df])' : '';
    if(new RegExp('(^|[^a-z\u00e4\u00f6\u00fc\u00df])'+escRe(key)+end).test(n)){ out.push(DE_EN[k]); terms++; }
  });
  return {de:true, extra:out.join('\n'), terms:terms};
}

function escRe(s){ return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }
function normText(s){
  return String(s||'').normalize('NFC').toLowerCase().replace(/[\u2010-\u2015_]/g,' ').replace(/-/g,' ').replace(/\s+/g,' ').trim();
}
function termRegex(term){
  var t = normText(term);
  if(!t) return null;
  return new RegExp('(?:^|[^a-z0-9])'+escRe(t).replace(/ /g,'\\s+')+'(?![a-z0-9])','i');
}
function wordSet(s){
  var m = normText(s).match(/[a-z0-9\u00C0-\u024F+#]+/g) || [];
  return new Set(m);
}

var SYN_INDEX = null;
function buildSynIndex(){
  var idx = {};
  SYNONYM_GROUPS.forEach(function(g){
    g.forEach(function(a){
      var k = normText(a);
      idx[k] = idx[k] || new Set();
      g.forEach(function(b){ idx[k].add(normText(b)); });
    });
  });
  SYN_INDEX = idx;
}
function termVariants(name){
  if(!SYN_INDEX) buildSynIndex();
  var k = normText(name);
  var out = new Set([k]);
  if(SYN_INDEX[k]) SYN_INDEX[k].forEach(function(v){ out.add(v); });
  return Array.from(out);
}

function buildProfile(text, languages){
  var tr = translateGerman(String(text||''));
  var full = String(text||'') + (tr.extra ? '\n' + tr.extra : '');
  return {
    text: String(text||''),
    german: tr.de, germanTerms: tr.terms,
    norm: ' '+normText(full)+' ',
    words: wordSet(full),
    languages: new Set((languages||[]).map(function(l){return normText(l);})),
    cache: {}
  };
}

/* Does the CV mention this skill/background (exact phrase or synonym; backgrounds also accept all their key words)? */
function cvHas(profile, name, loose){
  var key = (loose?'L:':'S:')+normText(name);
  if(key in profile.cache) return profile.cache[key];
  var found = false, vs = termVariants(name);
  for(var i=0;i<vs.length && !found;i++){
    var re = termRegex(vs[i]);
    if(re && re.test(profile.norm)) found = true;
  }
  if(!found && loose){
    var ws = (normText(name).match(/[a-z0-9]+/g)||[]).filter(function(w){return w.length>=4 && !STOP.has(w);});
    if(ws.length>=2 && ws.every(function(w){return profile.words.has(w);})) found = true;
  }
  profile.cache[key] = found;
  return found;
}

var SOFT_RE = /^(communication|communication skills|problem solving|teamwork|team work|team player|collaboration|time management|critical thinking|leadership|adaptability|flexibility|creativity|presentation skills|handling pressure|interpersonal skills|organi[sz]ational skills|self motivation|attention to detail|relationship management|negotiation|active listening|emotional intelligence|decision making|multitasking|work ethic)$/;

function textKeywords(listing){
  var freq = {};
  function add(txt,w){
    (normText(txt).match(/[a-z]{4,}/g)||[]).forEach(function(t){
      if(STOP.has(t)) return;
      freq[t] = (freq[t]||0)+w;
    });
  }
  add(listing.title,3);
  add(String(listing.description||'').slice(0,1500),1);
  return Object.keys(freq).sort(function(a,b){return freq[b]-freq[a] || (a<b?-1:1);}).slice(0,30);
}

function needsEnrolment(listing){
  var steps = (listing.steps||[]).some(function(s){return /student certificate/i.test(String(s));});
  return steps || /currently enrolled|enrolled student|must be a student/i.test(String(listing.description||''));
}

/* ---------- ranking ----------
   scoreListing(cvProfile, listing) -> {score 0-100, matchedReq[], matchedPref[], missingReq[], flags[], excluded,
   reqN, prefN, titleShare 0-1, sim 0-1, reasons[]}. excluded is a reason string when a required language is missing.
   The score adds four parts, each 0-1:
   - title: how well the listing title fits the CV's own role lines (headline, job and degree lines), word by word
     (rare title words count more) and by job family (a general lexicon of fields, tools and job titles);
   - text: TF-IDF cosine between the CV and the listing (title, skills, backgrounds, description);
   - skills: IDF-weighted share of the listed skills found in the CV (soft skills count less);
   - field: share of the listed study backgrounds found in the CV.
   Weights and reference points are fixed, so a score means the same for every CV. */
var RANK_P = {wT:25, wS:50, wK:5, wB:0, soft:0.25, bodyT:0.35, famW:0.6, relW:0.5, headW:3, tMix:0.5, ltW:3, lsW:2, cosRef:0.30, kFloor:8, strongT:0.3};

/* Words in a title that say nothing about the field. */
var TITLE_GENERIC = new Set(('intern interns internship internships trainee traineeship junior senior jr sr weeks week term long mid short '+
  'program programme only required eu citizenship remote global international speaker speaking position opportunity '+
  'level entry graduate student students part full time assistant associate specialist executive officer representative manager lead head member staff').split(' '));
/* Words that make up CV section headings ("WORK EXPERIENCE", "WHAT I HAVE DONE"); such lines are not content. */
var SECTION_WORDS = new Set(('profile summary experience experiences education skills skill languages language projects project interests tools about me '+
  'career personal statement additional detail details contact certifications certification courses course coursework references hobbies '+
  'volunteering work professional relevant teaching technical other key core what i have done where worked why am changing path more my '+
  'and of short objective achievements awards publications employment history qualifications training background information '+
  'kurzprofil profil berufserfahrung ausbildung kenntnisse sprachen sprachkenntnisse projekte interessen weiterbildung sonstiges '+
  'pers\u00f6nliche daten f\u00e4higkeiten und').split(' '));
/* General job families. A listing title and the CV's role lines are each mapped to families; sharing one is a strong
   title fit, a related family a partial one. Entries are whole words or phrases (normalised, singular). */
var JOB_FAMILIES = {
  data:['data','analyst','analytics','analysis','statistics','statistical','statistician','business intelligence','sql','tableau','power bi','data science','data scientist','quantitative'],
  ai:['machine learning','ai','artificial intelligence','deep learning','ml','computer vision','nlp'],
  software:['software','developer','web development','web developer','frontend','front end','backend','back end','full stack','fullstack','programmer','programming','devops','infotech','information technology','cloud','computer science','computer engineering','app development','mobile','ios','android','qa','quality assurance','cyber','cybersecurity','game development','java','javascript','python developer'],
  marketing:['marketing','marketer','brand','branding','social media','content','seo','campaign','communications','public relations','pr','growth','copywriter','copywriting','advertising','media','digital marketing','influencer','community manager'],
  sales:['sales','business development','business developer','account manager','account executive','bdr','sdr','commercial','sales representative','salesperson','telesales','lead generation'],
  finance:['finance','financial','accounting','accountant','audit','auditing','auditor','tax','taxation','invoice','payable','receivable','payment','bookkeeping','bookkeeper','treasury','controlling','controller'],
  hr:['hr','human resources','human resource','recruiting','recruiter','recruitment','talent acquisition','talent','payroll'],
  mechanical:['mechanical','mechatronics','manufacturing','cad','solidworks','robotics','aerospace','automotive','production engineer','design engineer','industrial engineering'],
  electrical:['electrical','electronics','electronic','embedded','telecommunication','power systems'],
  civil:['civil','architecture','architect','interior','construction','structural','urban planning'],
  teaching:['teacher','teaching','tutor','tutoring','education','educator','instructor','tefl','esl','language teaching','school','lecturer','trainer'],
  design:['designer','design','graphic','graphics','ux','ui','visual design','illustrator','illustration','figma','creative','web design','product design'],
  supply:['supply chain','logistics','logistic','procurement','purchasing','warehouse','inventory','freight','shipping','buyer','import','export','customs'],
  hospitality:['hotel','hospitality','tourism','tour','travel','front office','front desk','receptionist','reception','guest','restaurant','concierge','event','events'],
  service:['customer service','customer support','call center','client service','customer success','customer care','help desk'],
  project:['project management','project manager','project coordinator','project specialist','program coordinator','pmo','scrum master','project'],
  business:['business administration','business','administration','administrative','operations','office','management','consulting','consultant','strategy','entrepreneurship'],
  research:['research','researcher','scientist','laboratory','biology','chemistry','physics','biotechnology'],
  health:['medical','pharmacy','pharmaceutical','nurse','nursing','health','clinical','patient','healthcare'],
  law:['law','legal','lawyer','compliance','paralegal']
};
var FAMILY_RELATED = {data:['ai','software','finance','research','business'], ai:['data','software','research'], software:['data','ai','electrical'],
  marketing:['sales','design','business'], sales:['marketing','service','business'], finance:['data','business'], hr:['business'],
  mechanical:['electrical','civil','supply'], electrical:['mechanical','software'], civil:['mechanical','design'], teaching:['hr'],
  design:['marketing','civil'], supply:['business','mechanical'], hospitality:['service','sales'], service:['hospitality','sales'],
  project:['business'], business:['project','finance','marketing','sales','hr','supply'], research:['data','health'], health:['research'], law:['business']};

function stemWord(w){ return (w.length>4 && /s$/.test(w) && !/ss$/.test(w)) ? w.slice(0,-1) : w; }
function stem6(w){ w = stemWord(w); return w.length>6 ? w.slice(0,6) : w; }
function famIndex(){
  if(famIndex.idx) return famIndex.idx;
  var idx = [];
  Object.keys(JOB_FAMILIES).forEach(function(f){
    JOB_FAMILIES[f].forEach(function(k){ var t = normText(k).split(' ').map(stemWord).join(' '); idx.push({f:f, n:t.length, re:new RegExp(' '+escRe(t)+' ','g')}); });
  });
  /* Longest phrases first, and a matched phrase is blanked out, so "business developer" is sales, not software. */
  idx.sort(function(a,b){ return b.n-a.n; });
  famIndex.idx = idx;
  return idx;
}
/* Families named in a text: {family: true}. */
function familiesOf(txt){
  var s = ' '+(normText(markIT(txt)).match(/[a-z0-9+#]+/g)||[]).map(stemWord).join(' ')+' ', out = {};
  famIndex().forEach(function(e){
    e.re.lastIndex = 0;
    if(e.re.test(s)){ out[e.f] = true; s = s.replace(e.re, function(m){ return new Array(m.length+1).join(' '); }); }
  });
  return out;
}
var FAMILY_LABELS = {data:'data and analytics', ai:'AI and machine learning', software:'software and IT', marketing:'marketing and communications',
  sales:'sales and business development', finance:'finance and accounting', hr:'human resources', mechanical:'mechanical engineering',
  electrical:'electrical engineering', civil:'civil engineering and architecture', teaching:'teaching and education', design:'design',
  supply:'supply chain and logistics', hospitality:'hospitality and tourism', service:'customer service', project:'project management',
  business:'business administration', research:'research and science', health:'health', law:'law'};
/* Affinity 0-1 between the CV's families and a listing's: 1 for a shared family, relW for a related one. */
function famAffinity(cvF, lF){
  var best = {v:0, f:null};
  for(var f in lF){
    if(cvF[f]) return {v:1, f:f};
    var rel = FAMILY_RELATED[f]||[];
    for(var i=0;i<rel.length;i++) if(cvF[rel[i]] && !best.f) best = {v:RANK_P.relW, f:f};
  }
  return best;
}

function isHeading(line){
  var ws = normText(line).replace(/[^a-z\u00e4\u00f6\u00fc\u00df ]/g,' ').split(' ').filter(Boolean);
  if(!ws.length || ws.length>6 || /\d/.test(line)) return false;
  return ws.every(function(w){ return SECTION_WORDS.has(w); });
}
function stripContact(line){
  return String(line).replace(/\S+@\S+/g,' ').replace(/(https?:\/\/)?(www\.)?[a-z0-9\-]+\.(com|org|net|io|dev|de|eu|example)\S*/gi,' ').replace(/\+?\d[\d ()\-]{6,}\d/g,' ');
}
/* The CV's role lines: the top block (name, headline) and every non-bullet line with a year (job and degree lines). */
function cvParts(text){
  var lines = String(text||'').split(/\r?\n/), head = [], role = [], body = [], seenHeading = false, inLang = false;
  lines.forEach(function(raw){
    var line = stripContact(raw), t = line.trim();
    if(!t) return;
    /* The languages section is left out: required languages are checked separately. */
    if(isHeading(t)){ seenHeading = true; inLang = /language|sprach/i.test(t); return; }
    if(inLang) return;
    body.push(line);
    var nw = t.split(/\s+/).length;
    if(!seenHeading && head.length<5 && nw<=15){ head.push(line); return; }
    if(!/^[\-*\u2022\u00b7.>]/.test(t) && nw<=22 && /\b(19|20)\d\d\b|\b(present|now|today|heute)\b/i.test(t)) role.push(line);
  });
  return {head:head.join('\n'), role:role.join('\n'), body:body.join('\n')};
}
/* English terms for the German words in a text (see DE_EN). */
function deTerms(text){
  var n = ' '+normText(text)+' ', out = [];
  Object.keys(DE_EN).forEach(function(k){
    var key = normText(k), end = DE_WHOLE.test(key) ? '(?![a-z\u00e4\u00f6\u00fc\u00df])' : '';
    if(new RegExp('(^|[^a-z\u00e4\u00f6\u00fc\u00df])'+escRe(key)+end).test(n)) out.push(DE_EN[k]);
  });
  return out.join('\n');
}

/* Corpus statistics over all listings, built once per listings array: word IDF, title-word IDF, skill IDF,
   one TF-IDF vector and one set of title words and families per listing. */
var CORPUS = null, CORPUS_LISTINGS = [];  /* set when listings.json loads */
/* "IT" (information technology) is told apart from the pronoun "it" by its capitals. */
function markIT(txt){ return String(txt||'').replace(/(^|[^A-Za-z])IT(?![A-Za-z])/g,'$1 infotech '); }
function simTokens(txt){
  return (normText(markIT(txt)).match(/[a-z][a-z0-9+#]{1,}/g)||[]).filter(function(w){return (w.length>2 || w==='ai' || w==='ux' || w==='ui' || w==='hr' || w==='bi' || w==='pr') && !STOP.has(w);})
    .map(stemWord);
}
function langWords(L){
  var s = new Set(['language','languages','native','fluent','fluently','speaker','speaking','mother','tongue','conversational','proficient','proficiency','basic','intermediate','advanced','bilingual']);
  L.forEach(function(l){ (l.languages||[]).forEach(function(x){ (normText(x.name).match(/[a-z]+/g)||[]).forEach(function(w){ s.add(w); }); }); });
  L.forEach(function(l){ (normText(String(l.country||'')+' '+String(l.location||'')).match(/[a-z]+/g)||[]).forEach(function(w){ if(w.length>2) s.add(w); }); });
  ['english','german','french','spanish','italian','portuguese','arabic','dutch','danish','swedish','norwegian','finnish','polish','czech','russian','turkish','greek','chinese','mandarin','japanese','korean','hindi','romanian','bulgarian','croatian','serbian','hungarian','ukrainian','vietnamese','thai'].forEach(function(w){ s.add(w); });
  return s;
}
function titleWords(title, LW){
  var t = String(title||'').replace(/\[[^\]]*\]/g,' ').replace(/\([^)]*\)/g,' ');
  var out = [], seen = {};
  out.raw = [];
  simTokens(t).forEach(function(w){ if(TITLE_GENERIC.has(w) || LW.has(w)) return; var s = stem6(w); if(!seen[s]){ seen[s]=1; out.push(s); out.raw.push(w); } });
  return out;
}
function getCorpus(){
  var L = CORPUS_LISTINGS||[];
  if(CORPUS && CORPUS.src===L && CORPUS.p===RANK_P) return CORPUS;
  var N = L.length, df = {}, sdf = {}, tdf = {}, tfs = [], LW = langWords(L), info = {};
  L.forEach(function(l){
    var tf = {};
    function add(t,w){ simTokens(t).forEach(function(x){ tf[x]=(tf[x]||0)+w; }); }
    add(l.title,RANK_P.ltW);
    var ss = {};
    (l.skills||[]).concat(l.backgrounds||[]).forEach(function(s){ if(s && s.name){ add(s.name,RANK_P.lsW); ss[normText(s.name)]=1; } });
    add(String(l.description||''),1);
    Object.keys(tf).forEach(function(k){ df[k]=(df[k]||0)+1; });
    Object.keys(ss).forEach(function(k){ sdf[k]=(sdf[k]||0)+1; });
    var tw = titleWords(l.title, LW);
    tw.forEach(function(w){ tdf[w]=(tdf[w]||0)+1; });
    var fam = familiesOf(String(l.title||'').replace(/\[[^\]]*\]/g,' '));
    tfs.push(tf);
    info[l.id] = {tw:tw, fam:fam};
  });
  function idf(k){ return Math.log((N+1)/((df[k]||0)+1)) + 0.01; }
  function vec(tf){ var v={}, n=0; for(var k in tf){ var x=(1+Math.log(tf[k]))*idf(k); v[k]=x; n+=x*x; } return {v:v, n:Math.sqrt(n)||1}; }
  var byId = {};
  L.forEach(function(l,i){ byId[l.id] = vec(tfs[i]); info[l.id].tidf = info[l.id].tw.map(function(w){ return Math.log((N+1)/((tdf[w]||0)+1)) + 0.1; }); });
  CORPUS = {src:L, p:RANK_P, N:N, df:df, LW:LW, vec:vec, byId:byId, info:info, skillIdf:function(k){ return Math.log((N+1)/((sdf[k]||0)+1)); }};
  return CORPUS;
}
/* Per-CV structures, built once per CV and corpus: role words, families, TF-IDF vector and cosine to every listing. */
function cvModel(profile){
  var C = getCorpus();
  if(profile.model && profile.model.src===C) return profile.model;
  var parts = cvParts(profile.text);
  var de = profile.german ? '\n'+deTerms(parts.head+'\n'+parts.role) : '';
  var roleTxt = parts.head+'\n'+parts.role+de;
  var roleSet = {}, bodySet = {};
  simTokens(roleTxt).forEach(function(w){ roleSet[stem6(w)] = 1; });
  simTokens(parts.body+(profile.german?'\n'+deTerms(parts.body):'')).forEach(function(w){ bodySet[stem6(w)] = 1; });
  var fam = familiesOf(parts.head+de);
  var famRole = familiesOf(roleTxt);
  for(var f in famRole) if(!fam[f]) fam[f] = 'role';
  var tf = {};
  function add(t,w){ simTokens(t).forEach(function(x){ tf[x]=(tf[x]||0)+w; }); }
  add(parts.body + (profile.german ? '\n'+deTerms(parts.body) : ''), 1);
  add(roleTxt, RANK_P.headW-1);
  /* Words no listing uses (names, places, untranslated German) cannot match anything; leaving them out of the
     CV vector keeps cosines on the same scale for every CV. */
  for(var k0 in tf) if(!C.df[k0]) delete tf[k0];
  var cv = C.vec(tf), cos = {};
  Object.keys(C.byId).forEach(function(id){
    var lv = C.byId[id], s = 0;
    for(var k in lv.v){ if(cv.v[k]) s += lv.v[k]*cv.v[k]; }
    cos[id] = s/(lv.n*cv.n);
  });
  var bodyProfile = {norm:' '+normText(parts.body+'\n'+(profile.german?deTerms(parts.body):''))+' ', words:wordSet(parts.body+'\n'+(profile.german?deTerms(parts.body):'')), cache:{}};
  profile.model = {src:C, roleSet:roleSet, bodySet:bodySet, fam:fam, cos:cos, bodyProfile:bodyProfile};
  return profile.model;
}

/* Title fit 0-1 and the words or family behind it. */
function titleFit(M, inf, title){
  var tot = 0, got = 0, hitW = [];
  inf.tw.forEach(function(w,i){
    var x = inf.tidf[i]; tot += x;
    if(M.roleSet[w]){ got += x; hitW.push(inf.tw.raw ? inf.tw.raw[i] : w); } else if(M.bodySet[w]) got += x*RANK_P.bodyT;
  });
  var lex = tot ? got/tot : 0;
  var af = famAffinity(M.fam, inf.fam), fa = af.v * RANK_P.famW;
  return {v:RANK_P.tMix ? (1-RANK_P.tMix)*Math.max(lex,fa) + RANK_P.tMix*(lex+fa)/2 : Math.max(lex, fa), lex:lex, fam:fa, famName:af.f, words:hitW};
}

function titleRelevance(profile, listing){
  var inf = getCorpus().info[listing.id];
  return inf ? titleFit(cvModel(profile), inf, listing.title).v : 0;
}
function similarity(profile, listing){
  var c = cvModel(profile).cos[listing.id];
  return c==null ? 0 : Math.min(1, c/0.18);
}

/* Fixed curve from the raw 0-100 mix to the shown score, the same for every CV: raw CAL_CUTS[0] -> 45 ("Possible"),
   CAL_CUTS[1] -> 70 ("Strong"); flatter above 70 so the best roles do not tie at 100. */
var CAL_CUTS = [28, 42];
function calibrate(raw){
  var a = CAL_CUTS[0], b = CAL_CUTS[1];
  if(raw<=a) return 45*raw/a;
  if(raw<=b) return 45 + 25*(raw-a)/(b-a);
  return Math.min(100, 70 + 30*(raw-b)/(100-b));
}
function scoreListing(profile, listing){
  var matchedReq=[], matchedPref=[], missingReq=[], flags=[], excluded=null, prefN=0, reasons=[];
  var C = getCorpus(), M = cvModel(profile), P = RANK_P;
  var wTotal=0, wGot=0, bTotal=0, bGot=0, hardHit=[], seen = {};
  (listing.skills||[]).forEach(function(s){
    if(!s || !s.name) return;
    var nk = normText(s.name);
    if(seen[nk]) return;
    seen[nk] = 1;
    if(!s.req) prefN++;
    var soft = SOFT_RE.test(nk) || /^(presentation skills|analytical thinking|critical thinking|detail oriented|work ethic|professional skills|personal skills and knowledge|internet usage|windows pc usage|computer|microsoft word|microsoft office|organisational management|research)$/.test(nk);
    var w = (s.req?1.5:1) * C.skillIdf(nk) * (soft?P.soft:1);
    wTotal += w;
    if(cvHas(profile,s.name,false)){
      wGot += w;
      (s.req?matchedReq:matchedPref).push(s.name);
      if(!soft) hardHit.push(s.name);
    } else if(s.req){
      missingReq.push(s.name);
    }
  });
  (listing.backgrounds||[]).forEach(function(b){
    if(!b || !b.name) return;
    var nk = normText(b.name);
    if(seen['b:'+nk] || nk==='other') return;
    seen['b:'+nk] = 1;
    var w = 0.5 + C.skillIdf(nk);
    bTotal += w;
    var dup = seen[nk];  /* also listed as a skill: counted for the field, shown once */
    if(cvHas(M.bodyProfile,b.name,true)){ bGot += w; if(!dup) (b.req?matchedReq:matchedPref).push(b.name); }
    else if(b.req && !dup) missingReq.push(b.name);
    if(!b.req && !dup) prefN++;
  });
  var inf = C.info[listing.id] || {tw:[], tidf:[], fam:{}};
  var T = titleFit(M, inf, listing.title);
  var c = M.cos[listing.id]; var sim = c==null ? 0 : Math.min(1, c/P.cosRef);
  var K = wTotal>0 ? wGot/Math.max(wTotal, P.kFloor) : 0;
  var B = bTotal>0 ? bGot/bTotal : 0;
  var raw = (P.wT*T.v + P.wS*sim + P.wK*K + P.wB*B) * 100/(P.wT+P.wS+P.wK+P.wB);
  var score = P.cal===0 ? raw : calibrate(raw);
  /* "Strong" (70+) needs the title to fit too: a role whose description resembles the CV but whose title shows
     a different job stays at most "Possible". */
  if(score>=69.5 && T.v<P.strongT) score = 69;
  if(!wTotal) flags.push('No skills listed: scored on title and text');
  if(T.lex>=0.5 && T.words.length) reasons.push('Title matches your experience: '+T.words.join(' '));
  else if(T.fam>=P.famW) reasons.push('Same field as your experience: '+FAMILY_LABELS[T.famName]);
  else if(T.fam>0) reasons.push('Related to your field: '+FAMILY_LABELS[T.famName]);
  if(hardHit.length) reasons.push('Skills you have: '+hardHit.slice(0,3).join(', '));
  /* Shown similarity: cosine / 0.18, capped at 1, so a typical strong fit reads about 0.7 ("high" in the UI). */
  var simShown = Math.min(1, sim*P.cosRef/0.18);
  if(simShown>=0.7) reasons.push('Description is close to your CV');
  else if(bGot>0) reasons.push('Your field of study is listed');
  (listing.languages||[]).forEach(function(l){
    if(!l.name) return;
    var has = profile.languages.has(normText(l.name));
    if(l.req && !has && !excluded) excluded = 'Requires '+l.name;
    if(!l.req && !has) flags.push('Preferred language: '+l.name);
  });
  if(needsEnrolment(listing)) flags.push('Asks for a student certificate');
  if(listing.nationalities && listing.nationalities.length) flags.push('Nationality restriction: '+listing.nationalities.join(', '));
  return {score:Math.max(0,Math.min(100,Math.round(score))), matchedReq:matchedReq, matchedPref:matchedPref, missingReq:missingReq, flags:flags, excluded:excluded,
    reqN:matchedReq.length+missingReq.length, prefN:prefN, titleShare:T.v, sim:simShown, reasons:reasons.slice(0,3), raw:raw};
}

function monthlyEur(listing){
  var s = Number(listing.salary);
  if(!isFinite(s) || s<=0) return null;
  var rate = EUR_RATES[String(listing.currency||'').toUpperCase()];
  if(!rate) return null;
  var f = 1, per = String(listing.period||'per month');
  for(var i=0;i<PERIOD_TO_MONTH.length;i++){ if(PERIOD_TO_MONTH[i][0].test(per)){ f = PERIOD_TO_MONTH[i][1]; break; } }
  return s*f*rate;
}

function isoToday(){
  var d = new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function daysBetween(fromIso,toIso){
  var a = Date.parse(fromIso+'T00:00:00Z'), b = Date.parse(toIso+'T00:00:00Z');
  if(isNaN(a)||isNaN(b)) return null;
  return Math.round((b-a)/86400000);
}
function slotOpen(slot,today){
  if(/closed|full|filled|expired|cancel|draft|inactive|archiv/i.test(String(slot.status||''))) return false;
  if(slot.available_openings===0) return false;
  var c = slot.applications_close_date;
  if(c && String(c).slice(0,10) < today) return false;
  return true;
}
/* partly_remote counts as both on-site and remote. */
function modeFlags(listing){
  var t = String(listing.type||'');
  if(/partly/i.test(t)) return {onsite:true, remote:true};
  if(/virtual|remote/i.test(t)) return {onsite:false, remote:true};
  return {onsite:true, remote:false};
}
function isRemote(listing){ return modeFlags(listing).remote; }
function slotDays(slot){
  var a = slot.start_date ? String(slot.start_date).slice(0,10) : '', b = slot.end_date ? String(slot.end_date).slice(0,10) : '';
  return (a && b) ? daysBetween(a,b) : null;
}
/* Duration buckets by slot start/end: short <= 3 months, mid 3-6, long 6-12, xl over 12. */
function durationOk(days, bucket){
  if(!bucket) return true;
  if(days===null) return false;
  if(bucket==='short') return days<=92;
  if(bucket==='mid') return days>92 && days<=183;
  if(bucket==='long') return days>183 && days<=366;
  return days>366;
}

/* Apply hard limits. Returns {ok, reason, slot}. Reason is a short label used for the funnel counts. */
function checkLimits(listing, lim, today){
  var c = (listing.country||'').toLowerCase();
  var mf = modeFlags(listing), fullRemote = mf.remote && !mf.onsite;
  /* A fully remote role does not belong to a country, so the "Only" list does not remove it. */
  if(lim.include.size && !fullRemote && !lim.include.has(c)) return {ok:false,reason:'Country not in your list'};
  if(lim.exclude.has(c)) return {ok:false,reason:'Excluded country'};
  if(lim.mode==='onsite' && !mf.onsite) return {ok:false,reason:'Remote role'};
  if(lim.mode==='remote' && !mf.remote) return {ok:false,reason:'On-site role'};
  if(lim.nationality){
    var nats = listing.nationalities||[];
    if(nats.length && !nats.some(function(n){ return normText(n)===lim.nationality; })) return {ok:false,reason:'Nationality restricted'};
  }
  var slots = (listing.slots||[]).filter(function(s){
    if(lim.openOnly && !slotOpen(s,today)) return false;
    var sd = s.start_date ? String(s.start_date).slice(0,10) : '';
    if(lim.startFrom && (!sd || sd < lim.startFrom)) return false;
    if(lim.startTo && (!sd || sd > lim.startTo)) return false;
    return true;
  });
  if(!slots.length){
    if(lim.startFrom||lim.startTo) return {ok:false,reason:'No slot in your start window'};
    return {ok:false,reason:'No open slot'};
  }
  if(lim.duration){
    slots = slots.filter(function(s){ return durationOk(slotDays(s), lim.duration); });
    if(!slots.length) return {ok:false,reason:'No slot of that length'};
  }
  slots.sort(function(a,b){ return String(a.applications_close_date||'9999').localeCompare(String(b.applications_close_date||'9999')); });
  if(lim.minPay>0){
    var m = monthlyEur(listing);
    if(m===null){ if(!lim.noPay) return {ok:false,reason:'Hidden: pay not listed'}; }
    else if(m<lim.minPay) return {ok:false,reason:'Below minimum pay'};
  }
  if(lim.graduated && lim.gradHide && needsEnrolment(listing)) return {ok:false,reason:'Needs current enrolment'};
  return {ok:true,slot:slots[0]};
}

function detectLanguages(text, langNames){
  var p = buildProfile(text,[]);
  return langNames.filter(function(n){ return cvHas(p,n,false); });
}

function csvCell(v){
  var s = String(v==null?'':v);
  if(/^[=+\-@\t\r]/.test(s)) s = "'"+s;
  return /[",\n\r]/.test(s) ? '"'+s.replace(/"/g,'""')+'"' : s;
}
function toCsv(rows){
  var head = ['Rank','Score','Title','Company','Country','Location','Type','Pay (local)','Pay (approx EUR/month)','Deadline','Start','Matched skills','Missing required','Flags','URL'];
  /* UTF-8 byte order mark first, so Excel reads accented country names correctly. */
  return '\uFEFF'+[head].concat(rows).map(function(r){return r.map(csvCell).join(',');}).join('\r\n')+'\r\n';
}
function safeHttps(u){ return typeof u==='string' && /^https:\/\//i.test(u) ? u : null; }

