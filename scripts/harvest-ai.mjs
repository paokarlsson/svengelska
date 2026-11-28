/**
 * Skördar det Claude skrivit ur exporterade filer, till banken som följer med
 * bygget: `src/app/offline/ai-bank.json`.
 *
 *     npm run harvest -- svengelska-2026-11-28-12-00.json logg.json …
 *     npm run harvest -- --dry fil.json      # visa vad som skulle läggas till
 *
 * Tar alla tre sorters export appen gör: filen från «Spara fil» (data och logg),
 * texten från «Kopiera data» och texten från «Kopiera logg». Det som plockas ut:
 *
 * - **Listor**, med felsvar och den nivå de skrevs för. Ur dataexporten (de
 *   egna listorna) och ur loggens `ai.got` för listor. Nivån läses ur listan,
 *   ur profilens anteckningar om varven, eller ur frågan till Claude.
 * - **Startrundans påståenden** och **dragens påståenden**, ur `ai.got` för
 *   startrundan, med åldern frågan gällde.
 * - **Avbrott**, ur `ai.got` och `break.got`, och ur profilens svar — men inte
 *   fröna i `breaks.ts`, som redan följer med.
 *
 * Det som redan finns i banken läggs inte till igen. Banken är vanlig JSON och
 * går att redigera för hand; skördat innehåll är text från en modell, och diffen
 * bör läsas innan den checkas in.
 *
 * Skriptet har inga beroenden, av samma skäl som `build-word-lists.mjs`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const bankPath = resolve(root, 'src', 'app', 'offline', 'ai-bank.json');
const TRAITS = ['challenge', 'playful', 'practical', 'persistent', 'careful'];

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const files = args.filter((arg) => arg !== '--dry');
if (files.length === 0) {
  console.error('Ange en eller flera exporterade filer: npm run harvest -- fil.json');
  process.exit(1);
}

/** Trappans ord i ordning, två per steg — för att läsa nivån ur en fråga. */
const ladder = [...readFileSync(resolve(root, 'src/app/intro/intro-run.ts'), 'utf8').matchAll(/\{ en: '([^']+)', shown:/g)].map(
  (match) => match[1],
);
const TOP = ladder.length / 2;

/** Fröna, som inte ska skördas: de följer redan med. */
const seeds = new Set(
  [...readFileSync(resolve(root, 'src/app/intro/breaks.ts'), 'utf8').matchAll(/(?:text|then): '([^']+)'/g)].map((match) =>
    match[1].toLowerCase(),
  ),
);

const bank = JSON.parse(readFileSync(bankPath, 'utf8'));
const added = { lists: [], statements: [], traits: [], breaks: [] };

const norm = (text) => String(text).trim().toLowerCase().replace(/\s+/g, ' ');
const isStatement = (text) => typeof text === 'string' && text.trim().length > 0 && text.length <= 120 && !text.includes('?');

function ageFromRequest(request) {
  if (/Ålder: under 13/.test(request)) return 'child';
  if (/Ålder: 13–17/.test(request)) return 'teen';
  if (/Ålder: vuxen/.test(request)) return 'adult';
  return null;
}

/** Nivån en lista skrevs för, ur frågan: steget med orden eleven inte klarade. */
function levelFromRequest(request) {
  if (/Nivå: klarar inte de lättaste orden/.test(request)) return 0;
  if (/Nivå: klarar även ord som/.test(request)) return TOP;
  const failed = request.match(/Nivå: klarar ord som .*?, men inte «([^»]+)»/);
  if (failed) {
    const index = ladder.indexOf(failed[1]);
    if (index >= 0) return Math.floor(index / 2);
  }
  return null;
}

function addList(name, words, level, age, source) {
  if (typeof name !== 'string' || !Array.isArray(words) || words.length === 0) return;
  const pairs = words
    .map((word) => (typeof word === 'string' ? (([en, sv]) => ({ en, sv }))(word.split('=')) : word))
    .filter((pair) => pair && typeof pair.en === 'string' && typeof pair.sv === 'string' && pair.en.trim() && pair.sv.trim());
  if (pairs.length === 0) return;
  const hasDistractors = pairs.some((pair) => pair.distractorsEn?.length || pair.distractorsSv?.length);
  const existing = bank.lists.find((list) => norm(list.name) === norm(name));
  if (existing) {
    // En bättre version av samma lista ersätter den sämre: med felsvar, med nivå.
    const better = (hasDistractors && !existing.words.some((pair) => pair.distractorsEn?.length)) || (existing.level == null && level != null);
    if (!better) return;
    Object.assign(existing, { words: hasDistractors ? pairs : existing.words, level: existing.level ?? level, age: existing.age ?? age });
    added.lists.push(`${name} (bättre: ${source})`);
    return;
  }
  bank.lists.push({ name: name.trim(), level, age, words: pairs });
  added.lists.push(`${name} — nivå ${level ?? '?'}, ${age ?? 'ålder okänd'}, ${pairs.length} ord${hasDistractors ? '' : ', utan felsvar'} (${source})`);
}

function addStatement(text, opens, age) {
  if (!isStatement(text) || typeof opens !== 'string' || !opens.trim()) return;
  if (bank.statements.some((item) => norm(item.text) === norm(text))) return;
  bank.statements.push({ text: text.trim(), opens: opens.trim(), age });
  added.statements.push(`${text} → ${opens}`);
}

function addTrait(trait, text, keyed, age) {
  if (!TRAITS.includes(trait) || !isStatement(text) || (keyed !== 1 && keyed !== -1)) return;
  if (bank.traits.some((item) => norm(item.text) === norm(text))) return;
  bank.traits.push({ trait, text: text.trim(), keyed, age });
  added.traits.push(`${trait}: ${text}`);
}

function addBreak(text, opens, age) {
  if (!isStatement(text) || typeof opens !== 'string' || !opens.trim() || seeds.has(norm(text))) return;
  if (bank.breaks.some((item) => norm(item.text) === norm(text))) return;
  bank.breaks.push({ text: text.trim(), opens: opens.trim(), age });
  added.breaks.push(`${text} → ${opens}`);
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function harvestData(data) {
  const profile = data.profile ?? null;
  const age = profile?.age ?? null;
  const aims = new Map((profile?.rounds ?? []).map((round) => [round.list, round.aim]));
  for (const list of data.lists ?? []) {
    if (list.own) addList(list.name, list.words, list.level ?? aims.get(list.id) ?? null, age, 'dataexport');
  }
  for (const note of profile?.breaks ?? []) {
    addBreak(note.text, note.opens, age);
  }
}

function harvestLog(log) {
  for (const session of log.sessions ?? []) {
    const asks = new Map();
    const events = session.events ?? [];
    for (const [index, event] of events.entries()) {
      if (event.k === 'ai.ask') asks.set(event.call, event);
      if (event.k === 'ai.got' && event.reply && !event.error) {
        const request = asks.get(event.call)?.request ?? '';
        const age = ageFromRequest(request);
        const reply = parseJson(event.reply.text);
        if (!reply) continue;
        if (event.task === 'list') addList(reply.name, reply.words, levelFromRequest(request), age, 'logg');
        if (event.task === 'intro') {
          for (const item of reply.statements ?? []) addStatement(item.text, item.opens, age);
          for (const item of reply.traits ?? []) addTrait(item.trait, item.text, item.high ? 1 : -1, age);
        }
        if (event.task === 'break') for (const item of reply.breaks ?? []) addBreak(item.text, item.opens, age);
      }
      // Loggar från innan varje anrop loggades i sin helhet.
      if (event.k === 'list.got') {
        const kept = events.slice(index).find((later) => later.k === 'list.keep');
        const round = kept && events.slice(index).find((later) => later.k === 'round' && later.list === kept.id);
        const end = round && events.slice(events.indexOf(round)).find((later) => later.k === 'round.end');
        addList(event.name, event.words, end?.aim ?? null, null, 'äldre logg');
      }
      if (event.k === 'break.got') for (const item of event.breaks ?? []) if (typeof item === 'object') addBreak(item?.text, item?.opens, null);
    }
  }
}

for (const file of files) {
  const content = parseJson(readFileSync(file, 'utf8'));
  if (!content || content.app === undefined && content.data === undefined) {
    console.error(`${file}: inte en export från appen`);
    continue;
  }
  if (content.data) harvestData(content.data);
  if (content.log) harvestLog(content.log);
  if (content.exportVersion !== undefined) harvestData(content);
  if (content.logVersion !== undefined) harvestLog(content);
}

for (const [kind, items] of Object.entries(added)) {
  console.log(`${kind}: ${items.length} nya`);
  for (const item of items) console.log(`  + ${item}`);
}
if (dry) {
  console.log('(--dry: banken är orörd)');
} else {
  writeFileSync(bankPath, `${JSON.stringify(bank, null, 2)}\n`);
  console.log(`Skrev ${bankPath}`);
}
