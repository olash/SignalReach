// Cheap, deterministic checks that run on every post before it reaches the AI.
//
// Tuned on a hand-labelled sample of real search results (Reddit, X, LinkedIn, Hacker News,
// Bluesky). The useless posts that keyword search returns fall into a few groups: sellers
// advertising the very service the user sells (the biggest group by far), employment job ads,
// people looking for work, people looking for a co-founder, articles and listicles, closed
// requests, and posts with no request in them at all. Real leads ask for something in their
// first lines: "we're looking for", "I need a", "[Hiring]", "recommendations?".
//
// Everything here works on the post text alone, so it is free. The AI then scores what is left.

import { normalize, stemmedTokens } from './matching';

export const FILTER_REASONS = ['seller', 'job_ad', 'job_seeker', 'partner_search', 'content', 'closed', 'no_request', 'no_match'] as const;
export type FilterReason = (typeof FILTER_REASONS)[number];

export const FILTER_REASON_LABEL: Record<FilterReason, string> = {
  seller: 'selling a similar service',
  job_ad: 'job ads',
  job_seeker: 'looking for work',
  partner_search: 'looking for a co-founder or partner',
  content: 'articles and listicles',
  closed: 'already closed',
  no_request: 'not asking for anything',
  no_match: 'keyword not really there',
};

export interface QualityInput {
  title: string | null;
  content: string;
  community: string | null;
  hasLink?: boolean;
}

/** Everything a scan can drop a post for: the checks above plus the scan's own. */
export type ScanFilterReason = FilterReason | 'old' | 'excluded' | 'duplicate';

export const SCAN_FILTER_LABEL: Record<ScanFilterReason, string> = {
  ...FILTER_REASON_LABEL,
  old: 'too old to reply to',
  excluded: 'matched an exclude keyword or community',
  duplicate: 'the same post again',
};

export type QualityVerdict = { keep: true } | { keep: false; reason: FilterReason };

/** Lowercase, NFKD (turns 𝗯𝗼𝗹𝗱 Unicode into plain letters), straight quotes, "&" → "and". */
function clean(text: string): string {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/&/g, ' and ')
    .replace(/[ \t]+/g, ' ');
}

// Words that, after "looking for", mean the author is selling or job hunting, not buying.
const SELLER_OBJECTS = String.raw`(?:businesses|clients|companies|brands|startups|founders|new\s+clients|projects|new\s+projects|work|opportunities|collaborations|paid\s+collaborations|gigs|a\s+job|jobs?)\b`;
// Who sellers want to "work with": a buyer wants to work with a person, not with "businesses".
const WORK_WITH_OBJECTS = String.raw`(?:\w+\s+)?(?:businesses|clients|companies|brands|startups|founders|agencies|creators|entrepreneurs|small\s+businesses|new\s+clients|more\s+clients)\b`;
const NOT_NEGATED = String.raw`(?<!\b(?:don't|dont|doesn't|doesnt|didn't|won't|wont|no|not|never|without)\s(?:\w+\s)?)`;

/** Statements of need. These outweigh a stray sales phrase in the same post. */
const BUYER_STRONG: RegExp[] = [
  new RegExp(String.raw`\b(?:i|we|i'm|im|i am|we're|we are|currently|actively)\s+(?:\w+\s+){0,2}(?:looking|searching|seeking)\s+(?:for|to\s+(?:hire|find|outsource))\b(?!\s+${SELLER_OBJECTS})`),
  new RegExp(String.raw`\b(?:looking|hoping|wanting|want)\s+to\s+(?:work|collaborate|partner)\s+with\b(?!\s+${WORK_WITH_OBJECTS})`),
  new RegExp(String.raw`(?:^|[\n.!?|:]\s*)(?:currently\s+)?(?:looking|searching|seeking)\s+(?:for|to\s+hire)\b(?!\s+${SELLER_OBJECTS})`),
  new RegExp(String.raw`${NOT_NEGATED}\bneed(?:ed|ing)?\s+(?:a|an|some|someone|somebody|help|advice|recommendations?|suggestions?|to\s+(?:hire|find|connect))\b`),
  new RegExp(String.raw`${NOT_NEGATED}\b(?:i|we)\s+(?:really\s+|urgently\s+|still\s+|also\s+)?need\b`),
  /\b(?:developer|designer|agency|freelancer|consultant|expert|help|someone|engineer|writer|editor|marketer|studio|partner|builder)s?\s+(?:urgently\s+)?needed\b/,
  /\b(?:looking|want|wanting|planning|hoping)\s+to\s+(?:hire|outsource|find|engage|bring\s+on)\b/,
  /\[\s*(?:hiring|task|request|wtb)\s*\]/,
  /\bbudget\s*(?:is|of|:|around|~|between|up\s+to)?\s*[$€£₹]?\s?\d/,
  /\b(?:happy|willing)\s+to\s+pay\b/,
];

/** Softer hints: questions and requests for opinions. */
const BUYER_SOFT: RegExp[] = [
  /\b(?:can|could|would)\s+(?:anyone|someone|anybody|you\s+guys|you)\s+(?:please\s+)?(?:recommend|suggest|refer|point\s+me)\b/,
  /\b(?:any|some)\s+(?:recommendations?|suggestions?|referrals?)\b/,
  /\brecommendations?\s*(?:\?|for\b|on\b|please|needed|wanted)/,
  /\bwho\s+(?:do|would|should|can|did)\s+(?:you|i|we|y'all)\s+(?:use|recommend|hire|go\s+with|suggest|work\s+with)\b/,
  /\bwho\s+(?:have|has)\s+(?:you|y'all)\s+(?:hired|used|worked\s+with)\b/,
  /\b(?:where|how)\s+(?:can|do|should|would)\s+(?:i|we)\s+find\b/,
  /\b(?:anyone|anybody)\s+(?:know|recommend|here|that|who|have|got|able|available|interested)\b/,
  /\balternatives?\s+to\b/,
  /\breferrals?\s+(?:are\s+)?(?:welcome|appreciated|please)\b/,
  /\bhow\s+(?:do|does|did|should|can|would)\s+(?:you|i|we|y'all|people|others)\s+(?:handle|manage|deal\s+with|find|choose|pick)\b/,
  /\bwhat\s+(?:\w+\s+){0,3}(?:do|would|should|does)\s+(?:you|y'all|people|everyone)\s+(?:all\s+|guys\s+)?(?:use|recommend|suggest)\b/,
  /\bis\s+there\s+(?:a|an|any)\s+(?:\w+\s+){0,2}(?:alternative|tool|app|service|agency|freelancer|option|platform)s?\b/,
  /\b(?:switching|moving|migrating)\s+(?:away\s+)?from\b/,
  /\bhiring\b/, // job ads are removed separately, so what remains is someone hiring for a project
];
const BUYER = [...BUYER_STRONG, ...BUYER_SOFT];

/** How people shop for software: they compare and choose more than they "need a" product. */
const PRODUCT_CHOICE: RegExp[] = [
  /\bwhich\s+(?:\w+\s+){0,4}(?:is|are|would|should|do|does|did|works?|actually)\b/,
  /\bwhat(?:'s|\s+is|\s+are)\s+(?:the\s+|your\s+)?(?:best|favou?rite|go-to)\b/,
  /\bbest\s+(?:\w+\s+){0,4}(?:for|to|in\s+20\d\d)\b/,
  /\b(?:have|has)\s+(?:you|anyone|anybody|y'all)\s+(?:\w+\s+)?(?:implemented|used|tried|switched|rolled\s+out|found)\b/,
  /\b(?:stuck|torn|deciding|choosing|debating)\s+between\b|\bstruggling\s+to\s+(?:settle|choose|pick|decide|find)\b/,
  /\b(?:been\s+)?(?:looking\s+into|comparing|evaluating|trialing|trialling|shopping\s+for|in\s+the\s+market\s+for)\b/,
  /\b(?:thinking|considering)\s+(?:about\s+|of\s+)?(?:switching|moving|cancel+ing|leaving|replacing|dropping|ditching)\b/,
  /\bany\s+good\b|\bworth\s+(?:it|the\s+(?:money|price|cost))\b|\bwhat\s+(?:\w+\s+){0,3}(?:are\s+you|is\s+everyone)\s+(?:all\s+|guys\s+)?using\b/,
  /\b\w+\s+(?:vs\.?|versus)\s+\w+[^\n]{0,80}\?/,
];

/** Asking for something other than a hire or a purchase. */
const NON_BUYER_ASK = [
  /\b(?:need|needs|looking\s+for|seeking|want)\s+(?:\w+\s+){0,2}(?:feedback|testers?|beta\s+testers?|reviews?|upvotes?|votes|survey\s+responses|participants|karma)\b/,
  /\b(?:need|needs|looking\s+for|seeking|want)\s+(?:some\s+|honest\s+|your\s+)?(?:opinions?|thoughts|input)\s+(?:on|about|for)\s+(?:my|our|this)\b/,
  // Students asking for course material.
  /\b(?:question\s+papers?|past\s+papers?|syllabus|assignments?|homework|semester|b\.?\s?tech)\b/,
];

const PAIN = /\b(?:frustrated|fed\s+up|disappointed|terrible|awful|overpriced|ripped\s+off|nightmare|struggling\s+with|shocked\s+by|sick\s+of|unhappy\s+with|fired\s+our|ready\s+to\s+fire|let\s+down\s+by)\b/;

const CLOSED = /\b(?:role|position|job|gig)\s+(?:has\s+been\s+|is\s+)?filled\b|\bno\s+longer\s+(?:looking|available|hiring|needed)\b|\bthis\s+is\s+(?:now\s+)?closed\b|\b(?:edit|update)\s*[:-]?\s*(?:closed|filled|found\s+(?:someone|one))\b|\(\s*(?:closed|filled|role\s+filled)\s*\)/;

const JOB_SEEKER: RegExp[] = [
  /\b(?:i'm|im|i am)\s+(?:\w+\s+){0,3}(?:looking|searching|seeking)\s+(?:for\s+)?(?:\w+\s+){0,2}(?:work|a\s+job|jobs?|job\s+opportunities|opportunities|freelance\s+work|new\s+clients|clients|projects|gigs|paid\s+collaborations|collaborations|part[\s-]time|remote\s+work|internships?|roles?)\b/,
  /\blooking\s+for\s+(?:\w+\s+){0,2}(?:work|job\s+opportunities|opportunities|paid\s+collaborations|freelance\s+work|a\s+job|part[\s-]time|internships?|ojt)\b/,
  /\b(?:need|want|seeking|looking\s+for)\s+(?:\w+\s+){0,3}(?:internships?|ojt)\b/,
  /\bseeking\s+(?:a\s+)?referrals?\b/,
  /\bneed\s+extra\s+income\b/,
  /\bopen\s+to\s+(?:work|opportunities|offers)\b/,
  /\bavailable\s+for\s+(?:work|hire|freelance|projects|new\s+projects)\b/,
  /\[\s*seeking\s+work/,
];

const PARTNER: RegExp[] = [
  /\b(?:looking\s+for|seeking|need|find(?:ing)?|searching\s+for)\s+(?:an?\s+)?(?:[\w/-]+\s+){0,5}(?:co-?\s?founder|cofounder|business\s+partner)s?\b/,
  /\b(?:looking\s+for|seeking|need|find(?:ing)?|searching\s+for)\s+(?:an?\s+)?(?:[\w/-]+\s+){0,3}(?:sales|technical|equity|co-?founding|client\s+acquisition|growth)\s+partners?\b/,
  /\bpartner\s+(?:to|who\s+can)\s+(?:start|build|launch|grow|run)\b/,
  /\bi\s+have\s+the\s+idea\b|\bpotential\s+investors?\b/,
  /\bcommission[\s-]based\b|\b\d+\s?%\s+commission\b|\bup\s+to\s+\d+\s?%\s+commission\b/,
  /\b(?:bring|find)\s+(?:in\s+)?(?:clients|leads|customers)\s+for\b/,
  /\bequity\s+(?:only|split)\b/,
];

const JOB_AD: RegExp[] = [
  /\b(?:full[\s-]?time|fulltime|permanent\s+(?:role|position)|salary|per\s+annum|\(annual\)|benefits\s+package|health\s+insurance|401\s?\(?k\)?|paid\s+time\s+off)\b/,
  /^\W*remote\s+job\b/m,
  /\b(?:i'm|im|i am|we're|we are)\s+hiring\b/,
  /#hiring\b/,
  /\bjoin\s+(?:our|the|my)\s+(?:team|agency|company|studio)\b/,
  /\bto\s+join\s+us\b/,
  /\bready\s+for\s+a\s+new\s+challenge\b/,
  /\b(?:responsibilities|qualifications)\b|\brequirements\s*:/,
  /\b(?:level|salary|city|type)\s*:/,
  /\b(?:location|posted|job\s+details|eligibility|experience)\s*:|\bjob\s+board\b/,
  /\[\s*hiring\s*\][^\n]{3,100}\bat\s[^\n]{2,60}·/,
  /\b\d+\s?(?:–|-|to)\s?\d+\s+(?:yrs?|years?)\b|\bfreshers?\b|\b(?:ctc|lpa|cgpa)\b/,
  /\b(?:candidates|applicants)\b|\b(?:can|how\s+to)\s+apply\b/,
  /\b(?:is|are)\s+(?:now\s+|currently\s+)?hiring\b|^\W*[\w&.-]+\s+hiring\s*:/m,
  /\bapply\s+(?:now|today|here|via|at|through)\b/,
  /\b\d\s+days?\s+a\s+week\b/,
  /\bbase\s+(?:salary|pay)\b|(?:\/|\bper\s+)month\s+base\b/,
  /(?:[$€£₹]|\b(?:pkr|inr|usd|ksh|ngn|eur|gbp)\b)\s?[\d,.]+\s?k?\s?(?:-|–|to)\s?(?:[$€£₹]|\b(?:pkr|inr|usd|ksh|ngn|eur|gbp)\b)?\s?[\d,.]+\s?k?\s?(?:\/|per\s+)(?:month|year|yr|annum)\b/,
  /\[\s*hiring\s*\]\s*[-–:|]?\s*(?:junior|senior|lead|mid|head|principal|staff|intern)\b/,
];
const GIG = /\b(?:freelance|freelancer|contract(?:or)?|project[\s-]based|one[\s-]off|fixed\s+(?:price|budget|fee)|\$\d+\s*fixed|per\s+project|gig|short[\s-]term|for\s+a\s+(?:project|website|landing\s+page))\b/;

const CONTENT: RegExp[] = [
  /\b(?:top|best)\s+\d+\+?\b/,
  /\b\d+\+?\s+(?:things|ways|tips|reasons|mistakes|steps|lessons|ideas|tools|companies|agencies|questions)\b/,
  /^\W*(?:tl;?\s?dr|disclosure|key\s+takeaways?|table\s+of\s+contents)\b/m,
  /\bin\s+this\s+(?:article|post|guide|video|thread|blog)\b/,
  /\b(?:here's|here\s+is)\s+(?:how|why|a\s+(?:guide|process|list|breakdown))\b/,
  /\bbest\b[^.?!\n]{0,50}\b(?:companies|agencies|tools|software|platforms|services|apps|firms)\b[^.?!\n]{0,25}\b20\d\d\b/,
  /\bi\s+(?:researched|compared|tested|reviewed)\s+\d+\b/,
  /\bwhy\s+(?:does|do)\s+your\s+(?:business|brand|company|team)\b/,
  /\b(?:roundup|digest|press\s+release)\b/,
];

/** Each strong seller phrase adds 4; weaker hints add 1–3. Statements of need take 3 off each (up to 6). */
const SELLER_STRONG: RegExp[] = [
  /\b(?:i'm|im|i am|we're|we are)\s+(?:\w+\s+)?(?:offering|available\s+for|open\s+for|taking\s+on|accepting)\b/,
  /\b(?:i|we)\s+(?:offer|provide|specialize\s+in|specialise\s+in)\b/,
  /\b(?:hire\s+me|for\s+hire|available\s+for\s+hire|open\s+to\s+(?:work|new\s+(?:projects|clients)|freelance|commissions)|commissions?\s+(?:are\s+)?open)\b/,
  /\b(?:dm|message|contact|hit|ping)\s+me(?:\s+up)?\s+if\s+you\s+(?:need|want|are\s+looking|have)\b/,
  /\bif\s+you\s+(?:need|want|are\s+looking\s+for)\b[^.!?\n]{0,80}\b(?:dm|message|contact|reach\s+out|hit\s+me|ping)\b/,
  /\bmy\s+(?:services|rates|pricing|packages|portfolio|agency|studio)\b/,
  /\bour\s+(?:services|portfolio|clients|pricing|packages|agency|studio)\b/,
  /\bour\s+team\s+(?:builds|creates|designs|develops|delivers|can\s+help|helps|specializes)\b/,
  /\b(?:we|i)\s+(?:help|build|design|create|develop|craft|make)\b[^.!?\n]{0,50}\bfor\s+(?:businesses|startups|brands|companies|clients|founders|small\s+businesses|entrepreneurs)\b/,
  /\b(?:we|i)\s+help\s+(?:businesses|startups|brands|companies|clients|founders|you|entrepreneurs|small\s+businesses)\b/,
  new RegExp(String.raw`\blooking\s+for\s+${SELLER_OBJECTS}`),
  new RegExp(String.raw`\b(?:looking|hoping|want|wanting)\s+to\s+(?:work|collaborate|partner)\s+with\s+${WORK_WITH_OBJECTS}`),
  /\b(?:developer|designer|freelancer|agency|studio|consultant)\s+here\b/,
  /\b(?:book|schedule)\s+(?:a|your)\s+(?:free\s+)?(?:call|consultation|demo|discovery\s+call|strategy\s+call)\b/,
  /\bfree\s+(?:quote|consultation|audit|estimate|strategy\s+call)\b/,
  /\b(?:visit|check\s+out)\s+(?:our|my)\s+(?:website|site|page|portfolio|work|profile)\b/,
  /\bexplore\s+our\b/,
  /\b(?:call|email|contact|whatsapp)\s+us\b/,
  /(?:^|\n)\W*\[\s*(?:for\s+hire|fh|offer|offering|for\s+sale|selling|portfolio|seeking\s+work|dev|developer|self[\s-]?promo|promo|showcase)\s*\]/,
  /\b(?:we\s+are|we're|i\s+am|i'm)\s+the\s+(?:devs?|developers?|founders?|makers?|creators?|team\s+behind)\b/,
  /^\W*[\w.-]+\s*[:–—-]\s+(?:an?\s+)?(?:free|open[\s-]source|cheaper|better|simple)\s+alternative\s+to\b/m,
  /\bnew\s+in\s+v?\d+(?:\.\d+)+\b|\bv\d+(?:\.\d+)+\s+(?:is\s+)?(?:out|released|live)\b/,
];
/** Providers asking about their own business: what to charge, how to find clients. */
/** Ad openers phrased as a buyer's question: "Looking for a UI designer? DM me." */
const SELLER_HOOKS: RegExp[] = [
  // "Looking for a UI designer? Contact me on Discord", "Need a designer for your next project? DM me"
  /\b(?:looking\s+for|need|want)\s+(?:an?\s+)?[\w\s/&-]{2,40}\?[^\n]{0,40}?\b(?:contact|dm|message|hit|ping|reach|text|email|call)\s+(?:me|us)\b/,
  /\b(?:send|drop)\s+(?:me|us)\s+an?\s+(?:dm|message|direct\s+message)\b[^\n]{0,60}\b(?:your|you)\b|\byour\s+(?:next\s+)?(?:project|app|website|product)\b[^\n]{0,60}\b(?:dm|message|contact)\s+me\b/,
  /\b(?:designer|developer|engineer|freelancer|expert|consultant)s?\s+like\s+me\b/,
  /\bis\s+anyone\s+looking\s+for\s+an?\s+(?:\w+\s+){0,3}(?:designer|developer|freelancer|editor|writer|marketer|consultant)\b[^\n]{0,80}\b(?:i've|i\s+have|i'm|i\s+am)\b/,
  /^\W*are\s+you\s+looking\s+for\s+an?\b/m,
];

const PROVIDER_QUESTION = /\bhow\s+much\s+(?:(?:should|do|would|can)\s+(?:i|we)|(?:i|we)\s+(?:should|could|can))\s+charge\b|\bhow\s+(?:do|can|should|did)\s+(?:i|we|you)\s+(?:get|find|land|attract)\s+(?:my\s+|our\s+|your\s+)?(?:first\s+)?(?:\w+\s+)?(?:clients|customers|gigs)\b/;
const YOUR_BUSINESS = /\byour\s+(?:business|brand|company|website|site|customers|clients|startup|store|shop|audience|online\s+presence|growth)\b/g;
const BRAND_PITCH = /\b[A-Z][\w.&-]+(?:\s+[A-Z][\w.&-]+)?\s+(?:creates|builds|provides|offers|delivers|develops|designs|helps|specializes|crafts)\b/;
const LINK = /https?:\/\/|\bwww\.|\b[\w-]+\.(?:com|io|co|app|online|studio|dev|net|agency|design|tech)\b/;

function firstQuestion(text: string): string | null {
  const m = /^\W*([^?\n]{0,160}\?)/.exec(text);
  return m ? m[1] : null;
}

/** Drops sentences that end in "?": buyers ask questions, sellers make statements. */
function statements(text: string): string {
  return text
    .split(/(?<=[.!?\n])/)
    .filter((s) => !s.trim().endsWith('?'))
    .join(' ');
}

/** Removes clauses aimed at the reader ("whether you're looking to…", "if you need…"). Sellers use them; buyers don't. */
function withoutReaderClauses(text: string): string {
  return text
    .replace(/\b(?:if|whether|when|for\s+anyone\s+who|anyone\s+who)\s+(?:you|you're|you\s+are|you've)\b[^.!?\n]*/g, ' ')
    .replace(/\b(?:for|to|helping)\s+(?:business\s+owners|businesses|teams|founders|companies|brands|startups|people|those|anyone)\s+(?:who|that)\b[^.!?\n]*/g, ' ')
    .replace(/\byou\s+(?:don't|do\s+not|won't)\s+need\b[^.!?\n]*/g, ' ');
}

function countMatches(text: string, patterns: readonly RegExp[]): number {
  let n = 0;
  for (const re of patterns) if (re.test(text)) n++;
  return n;
}

export function buyerSignals(focus: string): number {
  return countMatches(withoutReaderClauses(focus), BUYER);
}

/**
 * True when a buyer phrase sits next to one of the keyword's subject words, so the request is
 * about what the user sells: "need a WordPress developer" counts for "website developer",
 * "I still need to finish my thesis" two sentences away from "website" does not.
 */
export function anchoredBuyerSignal(focus: string, subjectStems: readonly string[], patterns: readonly RegExp[] = BUYER): boolean {
  const text = withoutReaderClauses(focus);
  const want = new Set(subjectStems);
  for (const re of patterns) {
    for (const m of text.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))) {
      const around = text.slice(Math.max(0, m.index - 80), m.index + m[0].length + 120);
      if (stemmedTokens(around).some((t) => want.has(t))) return true;
    }
  }
  return false;
}

export function sellerScore(p: QualityInput, full: string, focus: string): number {
  // Only the opening statements count: a shop owner asking "how can we create a website?"
  // further down is not selling websites.
  const opening = statements(focus);
  let score = 4 * countMatches(opening, SELLER_STRONG);
  if (/\blet's\s+(?:connect|talk|build|work\s+together|chat)\b/.test(opening)) score += 2;
  for (const start of [p.title ?? '', p.content]) {
    const q = firstQuestion(clean(start));
    if (!q || !/^(?:need|looking\s+for|looking\s+to|want|searching\s+for|are\s+you|do\s+you|struggling|tired\s+of|ready\s+to)\b/.test(q.trim())) continue;
    score += /\byour\b/.test(q) ? 3 : 1; // "Need a website for your business?" is an ad hook
    break;
  }
  const yours = full.match(YOUR_BUSINESS)?.length ?? 0;
  if (yours >= 2) score += 2;
  const hashtags = full.match(/(?:^|\s)#[a-z]\w+/g)?.length ?? 0;
  if (hashtags >= 4) score += 2;
  else if (hashtags >= 2) score += 1;
  if (p.hasLink || LINK.test(full)) score += 1;
  if (p.community && /^r\/u_/i.test(p.community)) score += 3; // Reddit profile posts are mostly self-promotion
  if (/\b(?:we|i)\s+(?:build|design|create|develop|craft|deliver)\b/.test(opening)) score += 1;
  if (/\bspeciali[sz](?:e|es|ing)\s+in\b/.test(opening)) score += 2;
  if (/\bour\s+(?:code|work|designs?|expertise|experts|developers|designers)\b/.test(opening)) score += 2;
  if (/\b(?:affordable|best\s+prices?|low[\s-]cost|budget[\s-]friendly|competitive\s+rates)\b/.test(focus)) score += 1;
  if (BRAND_PITCH.test(`${p.title ?? ''}\n${p.content}`.normalize('NFKD').slice(0, 800))) score += 2;
  // Statements of need ("we're looking for an agency") outweigh sales phrases; questions count less.
  const strong = countMatches(withoutReaderClauses(opening), BUYER_STRONG);
  const soft = countMatches(withoutReaderClauses(focus), BUYER_SOFT);
  return score - 3 * Math.min(strong, 2) - Math.min(soft, 2);
}

export interface QualityContext {
  /** Competitor names from the workspace. A post that names one can be a lead without asking. */
  competitors?: readonly string[];
  /** What the business is: a freelance gig is a lead for a freelancer, not for a software product. */
  persona?: 'freelancer' | 'agency' | 'saas';
  /** Stemmed subject words of the keywords the post matched (see parseKeyword). */
  subjectStems?: readonly string[];
}

/**
 * Decides whether a post that matched a keyword is worth scoring. The order matters: the
 * checks for a specific kind of non-lead come first, so the reason shown is the useful one.
 */
export function assessPost(p: QualityInput, ctx: QualityContext = {}): QualityVerdict {
  const full = clean(`${p.title ?? ''}\n${p.content}`).slice(0, 6000);
  // Buyers say what they need in the title or the first lines.
  const focus = clean(`${p.title ?? ''}\n${p.content.slice(0, 600)}`);
  const buyerHits = buyerSignals(focus);

  if (CLOSED.test(full)) return { keep: false, reason: 'closed' };
  const community = (p.community ?? '').toLowerCase();
  if (/co-?founder/.test(community)) return { keep: false, reason: 'partner_search' };
  if (JOB_SEEKER.some((re) => re.test(focus))) return { keep: false, reason: 'job_seeker' };
  if (PARTNER.some((re) => re.test(focus))) return { keep: false, reason: 'partner_search' };
  if (PROVIDER_QUESTION.test(focus) || SELLER_HOOKS.some((re) => re.test(focus)) || sellerScore(p, full, focus) >= 3) {
    return { keep: false, reason: 'seller' };
  }
  const jobHits = countMatches(full, JOB_AD) + (/jobboard|jobs|internships?|careers?|hiring$/.test(community) ? 1 : 0);
  // Freelance and project requests borrow job-ad wording ("#hiring", "experience:"), so they need more of it.
  if (jobHits >= (GIG.test(full) ? 4 : 1)) return { keep: false, reason: 'job_ad' };
  if (buyerHits <= 1 && CONTENT.some((re) => re.test(full))) return { keep: false, reason: 'content' };
  // "Need testers / feedback for my site" asks for help, not for someone to hire.
  const opener = clean(p.title || p.content.split('\n')[0] || '').slice(0, 200);
  if (NON_BUYER_ASK.some((re) => re.test(opener))) return { keep: false, reason: 'no_request' };

  const competitorNamed = (ctx.competitors ?? []).some((c) => {
    const name = normalize(c);
    return name.length > 2 && normalize(focus).includes(name);
  });
  if (competitorNamed || PAIN.test(focus)) return { keep: true };
  const patterns = ctx.persona === 'saas' ? [...BUYER, ...PRODUCT_CHOICE] : BUYER;
  const asks = ctx.subjectStems?.length
    ? anchoredBuyerSignal(focus, ctx.subjectStems, patterns)
    : buyerHits > 0 || (ctx.persona === 'saas' && countMatches(focus, PRODUCT_CHOICE) > 0);
  return asks ? { keep: true } : { keep: false, reason: 'no_request' };
}

// ─── Job listings and company news ──────────────────────────────────────────
// These aren't people asking for something: they are companies that may need this business
// now. They skip the checks above (a job listing is a job ad by design) and get their own.

/** Staffing firms and recruiters post roles for unnamed clients: there is no company to contact. */
const STAFFING = /\b(staffing|recruit(?:ment|ing|ers?)|talent|headhunt\w*|executive search|\w+ search(?: partners| group)?$|placements?|workforce|personnel|hr solutions|manpower|resources(?:, inc\.?)?$|people$)\b/i;
/** Staffing and contract-labour firms that post most "contract" design and tech roles on LinkedIn. */
const STAFFING_FIRMS = [
  'robert half', 'insight global', 'teksystems', 'randstad', 'adecco', 'kforce', 'aerotek', 'hays', 'kelly services', 'kellymitchell', 'cybercoders',
  'toptal', 'upwork', 'fiverr', 'jobot', 'apex systems', 'allegis', 'creative circle', 'aquent', 'vitamin t', 'onward search', 'peoplecaddie', 'ssi people',
  'cerecore', 'catena solutions', 'seneca resources', 'talution', 'matlen silver', 'tekwissen', 'swoon', '24 seven', 'dahl consulting', 'judge group', 'beacon hill',
  'motion recruitment', 'collabera', 'experis', 'akkodis', 'modis', 'yoh', 'artech', 'mindlance', 'compunnel', 'diverse lynx', 'kentech', 'it associates',
  'sterling engineering', 'synergy business consulting', 'strategic staffing', 'horizontal talent', 'global technical talent',
];

/** Job titles that say the role isn't a permanent hire. */
export const NOT_PERMANENT = /\b(contract(?:or)?|freelance(?:r)?|part[- ]time|temporary|temp|interim|fractional|consultant|project[- ]based|\d+[- ]months?)\b/i;

/**
 * Headlines about money raised: "raises $5M", "lands €1.6 million", "seed round", "Series A".
 * A sum or a round has to be named: "raises questions" and "raises salaries" aren't funding.
 */
export const NEWS_TRIGGER =
  /\b(?:rais(?:es|ed)|secures?|secured|closes?|closed|lands?|landed|bags?|bagged|nabs?|snags?|launch(?:es|ed)? with)\s+(?:a\s+|an\s+|new\s+|over\s+|nearly\s+|about\s+)?(?:(?:us|a|c|s)?[$€£¥₹]|\d|rs\.?\s?\d|(?:usd|eur|gbp|inr)\s?\d)|\b(?:pre-seed|seed|series [a-f]|growth|funding|investment) (?:round|funding|raise|extension)\b|\bseries [a-f]\b|\bpre-seed\b/i;
/** Round-ups and opinion pieces: "10 startups that raised…", "Why seed rounds are shrinking". */
const NEWS_ROUNDUP = /^(?:\d+|top|the \d+|these|how|why|what|best)\b|\b(?:round-?up|weekly|this week in|startups? (?:that|to watch)|funding news)\b/i;

/** Employers that are agencies themselves: for an agency, a rival hiring, not a client. */
const AGENCY_EMPLOYER = /\b(?:agency|agencies|studios?|creatives?|branding|brandtech|design (?:group|co|company|collective)|digital agency|communications group)\b/i;

export function assessListing(p: { platform: 'jobs' | 'news'; title: string | null; authorName: string | null; persona?: 'freelancer' | 'agency' | 'saas' }): QualityVerdict {
  const title = p.title ?? '';
  if (p.platform === 'jobs') {
    const company = (p.authorName ?? '').toLowerCase();
    if (STAFFING.test(company) || STAFFING_FIRMS.some((f) => company.includes(f))) return { keep: false, reason: 'seller' };
    if (p.persona === 'agency' && AGENCY_EMPLOYER.test(company)) return { keep: false, reason: 'seller' };
    return { keep: true };
  }
  if (NEWS_ROUNDUP.test(title.trim())) return { keep: false, reason: 'content' };
  if (!NEWS_TRIGGER.test(title)) return { keep: false, reason: 'no_request' };
  return { keep: true };
}
