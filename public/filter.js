// unsaid writing filter. One file, used by both the browser (instant feedback) and the server (the real gate).
// Text is normalised first (width, case, look-alike letters, hidden characters, other-script digits), then checked.
const INVIS = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\u20E3]|\uDB40[\uDC00-\uDCFF]/g;
const LOOK = {"а":"a","в":"b","е":"e","ё":"e","к":"k","м":"m","н":"h","о":"o","р":"p","с":"c","т":"t","у":"y","х":"x","і":"i","ї":"i","ј":"j","ѕ":"s","ԁ":"d","ɡ":"g","ո":"n","ս":"u","α":"a","β":"b","ε":"e","η":"n","ι":"i","κ":"k","ν":"v","ο":"o","ρ":"p","τ":"t","υ":"u","χ":"x","ω":"w","ß":"ss","ø":"o","æ":"ae","œ":"oe","ł":"l","đ":"d","ı":"i","ц":"u","п":"n","г":"r","ш":"w","ь":"b","и":"u","д":"d"};
const DIGIT0 = [0x660,0x6F0,0x7C0,0x966,0x9E6,0xA66,0xAE6,0xB66,0xBE6,0xC66,0xCE6,0xD66,0xDE6,0xE50,0xED0,0xF20,0x1040,0x1090,0x17E0,0x1810,0xFF10];
const digits = v => v.replace(/\p{Nd}/gu, d => { const c = d.codePointAt(0); for (const z of DIGIT0) if (c >= z && c < z + 10) return String(c - z); return d; });
// one normalised copy: same width/case/script for everything a person can type
const lower = v => digits(v.normalize("NFKC").replace(INVIS, "").replace(/[\u{1F1E6}-\u{1F1FF}]/gu, c => String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 97))).toLowerCase(); // 🇦 → a
function clean(v){
  v = [...lower(v)].map(c => LOOK[c] || c).join("");
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
}
const NUMWORDS = {zero:0,oh:0,shunya:0,sunya:0,one:1,ek:1,two:2,do:2,three:3,teen:3,tin:3,four:4,char:4,chaar:4,five:5,paanch:5,panch:5,six:6,chhe:6,che:6,chhah:6,seven:7,saat:7,sat:7,eight:8,aath:8,ath:8,nine:9,nau:9,no:9};
const numbers = v => v.replace(/[a-z]+/g, w => w in NUMWORDS ? String(NUMWORDS[w]) : w);
const TLD_ANY = "com|net|org|info|biz|xyz|online|site|store|shop|link|click|live|club|top|blog|page";
const TLD_TIGHT = "in|me|co|io|ai|app|dev|ly|gg|tv|us|uk|ru|cn|de|fr|br|id|pk|bd|ph|ng|ke|tk|ml|gq|cf|ga|ee|to|cc|ws|sh|gl|be|it|es|nl|pl|tr|vn|jp|kr|au|ca|eu|im|so|fm|am|sg|my|ae|sa|eg|lk|np";
const RULES = [
  [/\*/, "No * symbols, please."],
  [/[a-z][%^~=<>{}\[\]|\\#$&+][a-z]/, "No symbols inside words, please."],
  [/@|\[\s*at\s*\]|\(\s*at\s*\)|\{\s*at\s*\}|\bat\s*(the\s*rate\s*)?(gmail|yahoo|hotmail|outlook|icloud|proton\w*|rediff\w*|live|ymail|mail)\b/, "No emails or handles. Strangers stay strangers."],
  [new RegExp(`https?|:\\/\\/|www\\s*\\.|\\w\\s*[.。．]\\s*(${TLD_ANY})\\b|\\w\\.(${TLD_TIGHT})\\b|[\\[(]\\s*dot\\s*[\\])]|\\bdot\\s*(${TLD_ANY}|in|co|io|me)\\b|\\b(bit\\.ly|t\\.me|wa\\.me|linktr\\.?ee|discord\\.gg)`), "No websites or links."],
  [{test: v => /\d(?:[\s().\-+\/_,]*\d){8,}/.test(numbers(v))}, "No phone numbers."],
  [/\b(insta(gram)?|ig|snapchat|snap\s*(id|chat|me)|telegram|tg|whats\s*app|watsapp|whatsap|discord|twitter|facebook|fb|messenger|tiktok|youtube|yt|onlyfans|reddit|linkedin|bereal|kik|wechat|viber|skype|linktree|gmail|yahoo|hotmail|outlook|icloud|protonmail|rediffmail|upi|gpay|paytm|phonepe|paypal|venmo|cash\s*app|e-?mail\s*(id|me|address)|mail\s*id)\b/, "No accounts or contact info. Strangers stay strangers."],
  [/\b(dm|add|follow|text|call|message|msg|ping|find|search|contact)\s*me\b|\bhmu\b|\bmy\s*(id|handle|number|no|num|insta|snap|acc(ount)?)\b|\buser\s*name\b|\b(number|num|id|insta)\s*(do|de|dedo|bhejo|send)\b|\b(mera|meri|mere)\s*(number|id|insta|account)\b|\b[ur]\/\w+/, "No accounts or contact info. Strangers stay strangers."],
  [/\b[a-z0-9]+_[a-z0-9_]+\b|\b(?=\w*[a-z]{3})(?=\w*\d{3})\w+\b/, "That looks like a username. Strangers stay strangers."]
];
// whole words, in English, Hindi/Hinglish, Urdu, Punjabi, Marathi, Bengali, Tamil, Telugu, Kannada, Malayalam,
// Spanish, Portuguese, French, German, Italian, Indonesian/Malay, Tagalog, Turkish, Russian and Arabic (romanised)
const BAD = new RegExp("\\b(" + [
  "f+u+c+k+\\w*","fck\\w*","fuk\\w*","fuq\\w*","phuck\\w*","motherf\\w*","sh+i+t+\\w*","sht","bitch\\w*","biatch","bastard\\w*","ass+hole\\w*","arse\\w*","dick|dicks|dickhead\\w*","cock|cocks|cocksuck\\w*","puss(y|ies)","cunt\\w*","slut\\w*","whore\\w*","porn\\w*","sex+y?","sexting","nudes?","horny","boob(s|ies)?","tits?","titties","wtf","stfu","kys","nigg\\w*","fag|fags|faggot\\w*","retard\\w*","wank\\w*","twat\\w*","douche\\w*","bollocks","jerk\\s*off",
  "chutiy\\w*","chutia","chootiy\\w*","choot","chut","madar\\w*chod","maderchod","mc","bc","bkl","bsdk","bhosd\\w*","bhosad\\w*","bh?en\\s*chod","beh?en\\s*chod","bh?ench\\w*","betichod","gaand\\w*","gand","gandu","lund","lauda","lavda","lawda","lavde","lawde","laude","lodu","randi\\w*","harami\\w*","haramzad\\w*","kamina","kamine","kamini","jhaat\\w*","jhant\\w*","tatte","chodu","bhadwa","bhadwe","bhadve","teri\\s*ma+\\s*ki",
  "pencho","penchod","phudd?i","fuddi","zavadya","zhavadya","bhikarchot","lavdya","bokachod\\w*","khanki","punda","pundai","otha","thevd?iya","thevidiya","koothi","oombu","dengu","lanja","puku","modda","bolimaga","soolemaga","myre","myru","thayoli","kunna",
  "puta","puto","putas","pendejo\\w*","cabron\\w*","mierda","joder","gilipollas","verga","ching(a|ada|ado|ar)\\w*","culero","maricon\\w*","porra","caralho","buceta","viado","foda\\w*","merda","putain","merde","salope","connard","connasse","encule\\w*","nique","scheisse","arschloch","fotze","wichser","hurensohn","ficken","cazzo","vaffanculo","stronzo","puttana","minchia","bangsat","kontol","memek","ngentot","pukimak","putangina","tangina","gago","ulol","tarantado","kupal","orospu\\w*","siktir","amk","yarrak","blyat","blyad","cyka","pizda","nahui","mudak","sharmou?ta","kos\\s*omm?ak"
].join("|") + ")\\b");
const SCRIPT_BAD = /(चूतिया|चुतिया|मादरचोद|भेनचोद|बहनचोद|भोसड़|भोसड|गांड|गाँड|लंड|लौड़ा|लौडा|रंडी|हरामी|हरामज़ादा|हरामजादा|कमीना|झांट|चोदू|چوتیا|مادرچود|بہنچود|گانڈ|لنڈ|رنڈی|حرامی|শালা|চোদ|খানকি|блят|бляд|сука|хуй|хуё|пизд|ебат|ебан|ёбан|мудак|пидор|пидар|пидр|гандон|шлюх|залуп|дерьм|говн|شرموط|منيوك|قحب|عرص|كس\s*امك|(?:^|[^\u0600-\u06FF])(?:كس|زب|زبي|طيز|نيك|خول)(?=[^\u0600-\u06FF]|$))/;
const SQUASH = /(fuck|fuk|chutiy|chootiy|madarchod|maderchod|behenchod|bhenchod|benchod|bhosdi|bhosadi|betichod|nigger|faggot|pendejo|hijodeputa|putangina|vaffanculo|arschloch|hurensohn|motherfuck|asshole|bitch)/;
const leet = v => v.replace(/0/g,"o").replace(/[1!|]/g,"i").replace(/3/g,"e").replace(/4|@/g,"a").replace(/5|\$/g,"s").replace(/7|\+/g,"t").replace(/8/g,"b").replace(/9/g,"g");
const HARM = /\b(kill\s*your\s*self|go\s*die|nobody\s*(likes|loves|wants)\s*you|you\s*should\s*die)\b/;
function check(v){
  const c = clean(v), raw = lower(v);
  for (const [re,msg] of RULES) if (re.test(c)) return msg;
  const l = leet(c), sq = l.replace(/[^a-z]/g,""), one = sq.replace(/(.)\1+/g,"$1");
  if (SCRIPT_BAD.test(raw) || BAD.test(l) || HARM.test(c) || SQUASH.test(sq) || SQUASH.test(one) || SQUASH.test([...sq].reverse().join(""))) return "Let's keep it kind. No bad words.";
  return "";
}
const CRISIS = /(suicid|kill\s*my\s*self|end\s*my\s*life|want\s*to\s*die|wanna\s*die|don'?t\s*want\s*to\s*live|no\s*reason\s*to\s*live|self[\s-]*harm|hurt\s*my\s*self|cut\s*my\s*self|better\s*off\s*without\s*me|marna\s*chaht|mar\s*jaana|mar\s*jau|khud\s*ko\s*khatam|jeene\s*ka\s*mann\s*nahi|आत्महत्या|मरना\s*चाहत|खुदकुशी|ख़ुदकुशी|मर\s*जाऊ)/;
const crisis = v => CRISIS.test(lower(v)) || CRISIS.test(clean(v));
export {check, clean, crisis};
