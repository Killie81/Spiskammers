// Spiskammers – serverfunksjon som kaller Claude.
// API-nøkkelen ligger som hemmelighet (ANTHROPIC_API_KEY) i Supabase, aldri i appen.
// Moduser: "vare" (registrering inn), "uttak" (match mot lager + rest), "kvittering".
// Bare innloggede brukere slipper gjennom: den offentlige app-nøkkelen alene er ikke nok.

import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODEL = Deno.env.get("CLAUDE_MODEL") ?? "claude-sonnet-5-5";

type Kandidat = { id: string; navn: string; merke?: string | null; ean?: string | null; sted: string; andel: number; holdbarhet?: string | null };

const STEDER = "fryser, kjoleskap, kjoleskap_kjeller (ekstra kjøleskap i kjelleren rundt jul), bod, skap, skuffe, husholdning (vaskemiddel, poser, folie, tørkerull o.l.)";
const KATEGORIER = "drikke, meieri, kjott, fisk, frukt_gront, brod_bakst, torrvarer, hermetikk, frossen, palegg, sotsaker (sjokolade, godteri, chips, kjeks o.l.), hjemmelaget, ikke_mat (tannkrem, toalettpapir, lyspærer, servietter, vaskemiddel, klær o.l.), annet";

function idag() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Oslo" });
}

type Beholder = { navn: string; vekt_g: number };

function promptVare(ean: string | null, beholdere: Beholder[]) {
  return `Du ser et bilde av en matvare som skal registreres i en norsk husholdnings matlager.
${ean ? `Strekkoden er lest lokalt: ${ean}. Bruk den.` : "Ingen strekkode ble lest lokalt. Les sifrene hvis strekkoden er synlig."}
Dagens dato er ${idag()}. Mangler året i en dato på pakningen, bruk det nærmeste året som gir en dato fremover i tid.
Svar KUN med ett JSON-objekt:
{"vare": kort norsk varenavn slik det står på pakningen, "merke": streng eller null, "kategori": en av ${KATEGORIER},
 "ean": 8 eller 13 siffer eller null, "pakning_mengde": tall for hele pakningens innhold eller null, "pakning_enhet": "ml", "g" eller "stk",
 "andel_igjen": 0 til 1 avrundet til nærmeste 0,05 (1 = full/uåpnet) eller null, "holdbarhet": "ÅÅÅÅ-MM-DD" eller null,
 "dato_type": "best_for", "siste_forbruksdag" eller null, "lagringssted": en av ${STEDER}, "sikkerhet": "lav", "middels" eller "hoy",
 "alternativer": liste med inntil 2 andre varer det kan være,
 "vekt_g": står varen på en kjøkkenvekt, tallet på displayet i gram (kg ganges med 1000), ellers null,
 "stykkvis": true for frukt og grønt som brukes ett og ett stykk (bananer, appelsiner, klementiner, epler, pærer, kiwi, avokado, sitroner o.l.), ellers false,
 "antall_stk": for stykkvarer antall stykker på bildet, ellers null,
 "emballasje": {"materiale": "glass", "plast", "metall", "papp", "pose" eller "annet", "anslag_g": anslått vekt av den TOMME emballasjen i gram ut fra materiale og størrelse (f.eks. syltetøyglass 350 g ca. 180 g, plastboks 500 g ca. 25 g, hermetikkboks 400 g ca. 50 g, melkekartong 1 l ca. 32 g)} eller null,
 "beholder": ${beholdere.length ? `står varen i en av husstandens standardbeholdere (${beholdere.map((b) => b.navn).join(", ")}), navnet på den, ellers null` : "null"}}`;
}

function promptUttak(ean: string | null, kandidater: Kandidat[]) {
  const liste = kandidater.map((k) =>
    `- id=${k.id} | ${k.navn}${k.merke ? ` (${k.merke})` : ""}${k.ean ? ` | EAN ${k.ean}` : ""} | ${k.sted} | ${Math.round(k.andel * 100)} % igjen${k.holdbarhet ? ` | holdbar til ${k.holdbarhet}` : ""}`
  ).join("\n");
  return `Du ser et bilde av en matvare som tas ut av en norsk husholdnings matlager.
${ean ? `Strekkoden er lest lokalt: ${ean}.` : "Ingen strekkode ble lest lokalt."}
Dette er pakningene som ligger på lager nå:
${liste || "(lageret er tomt)"}
Finn pakningen på bildet i listen. Finnes flere like, velg den som er åpnet (under 100 %), ellers den med kortest holdbarhet.
Anslå også hvor mye som er igjen i pakningen på bildet.
Svar KUN med ett JSON-objekt:
{"pakning_id": id fra listen eller null hvis varen ikke finnes på lager, "vare": kort norsk navn på det du ser,
 "andel_igjen": 0 til 1 avrundet til nærmeste 0,05 eller null hvis det ikke kan sees, "grunnlag_mengde": én kort setning,
 "sikkerhet": "lav", "middels" eller "hoy", "alternative_ider": inntil 2 andre id-er fra listen det kan være,
 "vekt_g": står varen på en kjøkkenvekt, tallet på displayet i gram (kg ganges med 1000), ellers null,
 "antall_stk": er varen frukt o.l. som telles i stk, antall stykker på bildet, ellers null,
 "emballasje": {"materiale": "glass", "plast", "metall", "papp", "pose" eller "annet", "anslag_g": anslått vekt av den TOMME emballasjen i gram ut fra materiale og størrelse (f.eks. syltetøyglass 350 g ca. 180 g, plastboks 500 g ca. 25 g, hermetikkboks 400 g ca. 50 g, melkekartong 1 l ca. 32 g)} eller null}`;
}

type KurvVare = { id: string; navn: string; merke?: string | null; mengde?: number | null; enhet?: string | null; antall?: number };

function promptKvittering(kurv: KurvVare[]) {
  const kurvliste = kurv.map((k) =>
    `- id=${k.id} | ${k.merke ? `${k.merke} ` : ""}${k.navn}${k.mengde ? ` ${k.mengde} ${k.enhet ?? ""}` : ""} | ${k.antall ?? 1} stk`
  ).join("\n");
  return `Du ser en kvittering fra en norsk dagligvarebutikk. Tolk den slik at varene kan registreres i en husholdnings matlager.
Dagens dato er ${idag()}.
Regler:
- Én linje per vare. Står samme vare flere ganger, slå dem sammen og øk antall.
- Rabatter, kampanjer og "x for y" trekkes fra prisen på varen de gjelder og er ikke egne linjer.
- Pant, bæreposer og varer som ikke er mat eller drikke tas med, men merkes med riktig type. Hver linje på kvitteringen skal med, også tannkrem, toalettpapir, lyspærer, servietter, sokker og annet som ikke er mat: type "ikke_mat", kategori "ikke_mat", lagringssted "husholdning" og holdbarhet_dager null.
- Stykkvarer: frukt og grønt som brukes ett og ett stykk (bananer, appelsiner, klementiner, epler, pærer, kiwi, avokado, sitroner o.l.) får stykkvis true, antall = antall stykker, pakning_mengde 1 og pakning_enhet "stk".
  Er de kjøpt i løsvekt eller nett, anslå antall stykker fra vekten (banan ca. 180 g, eple og pære ca. 180 g, appelsin ca. 200 g, klementin ca. 70 g, kiwi ca. 90 g, avokado ca. 200 g, sitron ca. 120 g).
- Annen løsvekt (grønnsaker, ost i disk) får antall 1 og vekten som pakning_mengde i g.
- Står vekt eller kilopris på linjen (løsvekt, f.eks. «0,842 kg x 29,90 kr/kg»), ta med vekt_kg og kilopris. Ellers null.
- Anslå typisk holdbarhet i dager fra kjøp for hver matvare.
- Er du usikker på en forkortelse, gjett beste vare og sett sikker til false.
${kurv.length ? `- Disse varene ble fotografert i handlevogna før betaling. Finn kvitteringslinjen hver av dem tilsvarer
  (kvitteringen bruker ofte forkortelser) og sett kurv_id på linjen. Hver kurv-id brukes på høyst én linje.
${kurvliste}` : ""}
Svar KUN med ett JSON-objekt:
{"butikk": streng eller null, "dato": "ÅÅÅÅ-MM-DD" eller null, "total": tall eller null,
 "linjer": [{"tekst": teksten på kvitteringen, "vare": kort norsk varenavn, "kategori": en av ${KATEGORIER}, "antall": heltall,
 "pakning_mengde": tall eller null, "pakning_enhet": "ml", "g" eller "stk", "pris": linjens totalpris etter rabatt,
 "type": "mat", "pant", "pose" eller "ikke_mat", "lagringssted": en av ${STEDER}, "holdbarhet_dager": heltall eller null, "vekt_kg": tall eller null, "kilopris": tall eller null, "stykkvis": true eller false, "sikker": true eller false${kurv.length ? `, "kurv_id": id fra handlevogna eller null` : ""}}]}`;
}

const OPPSKRIFT_JSON = `{"navn": rettens navn, "beskrivelse": én kort setning, "porsjoner": heltall, "tid_min": heltall eller null,
 "kategori": "middag", "lunsj", "frokost", "dessert", "bakst", "tilbehor" eller "annet",
 "ingredienser": [{"navn": ingrediensens navn slik man kjøper den i butikken, i entall og uten tilberedning (f.eks. "løk", ikke "2 finhakkede løker"),
   "mengde": tall eller null, "enhet": "g", "kg", "ml", "dl", "l", "ss", "ts", "stk", "pk", "boks", "fedd", "klype" eller null,
   "basis": true for ting nesten alle har hjemme (salt, pepper, vann, matolje, sukker, hvetemel), ellers false}],
 "fremgangsmate": [ett steg per element, korte setninger på norsk]}`;

function promptOppskrift(tekst: string | null) {
  return `${tekst ? `Her er en oppskrift (tekst eller innholdet på en nettside):\n<<<\n${tekst}\n>>>` : "Du ser et bilde eller en PDF av en oppskrift."}
Gjør den om til en strukturert norsk oppskrift. Oversett til norsk om nødvendig, og bruk metriske mål.
Svar KUN med ett JSON-objekt:
${OPPSKRIFT_JSON}`;
}

type LagerLinje = { navn: string; sted?: string; andel?: number; holdbarhet?: string | null; antall?: number };

function promptMiddag(lager: LagerLinje[], favoritter: string[], ønske: string | null, antall: number) {
  const liste = lager.map((l) =>
    `- ${l.navn}${l.antall && l.antall > 1 ? ` × ${l.antall}` : ""} | ${l.sted ?? ""} | ${Math.round((l.andel ?? 1) * 100)} %${l.holdbarhet ? ` | holdbar til ${l.holdbarhet}` : ""}`
  ).join("\n");
  return `Du er kokken i en norsk familie med fire personer. Dagens dato er ${idag()}.
Dette har de hjemme nå:
${liste || "(lageret er tomt)"}
${favoritter.length ? `Favorittrettene deres: ${favoritter.join(", ")}.` : ""}
${ønske ? `Ønske for i dag: ${ønske}` : ""}
Foreslå ${antall} ulike middager. Bruk mest mulig av det de har, og prioriter varer som snart går ut på dato.
Det er fint om én av dem er en favoritt hvis den passer. Hold det til vanlig norsk hverdagsmat med ingredienser fra norsk dagligvarebutikk.
Svar KUN med ett JSON-objekt:
{"forslag": [{"hvorfor": én kort setning om hvorfor denne passer i dag (f.eks. hvilken vare som må brukes),
  "bruker": [navnene på lagervarene fra listen som brukes], "mangler": [ingredienser som må kjøpes, uten basisvarer],
  pluss alle feltene i en oppskrift: ${OPPSKRIFT_JSON}}]}`;
}

const AVDELINGER = "frukt_gront, brod_bakst, meieri, kjott, fisk, palegg, torrvarer, hermetikk, frossen, sotsaker, drikke, annet, ikke_mat (husholdning, gaver og alt som ikke er mat)";

function promptListe(tekst: string) {
  return `Her er en handleliste som en norsk familie har skrevet eller kopiert fra en annen app:
<<<
${tekst}
>>>
Gjør den om til varer på en handleliste.
Regler:
- Overskrifter, skilletegn og merkelapper som «###Kjøpt###», «Julehandel» eller kulepunkter er ikke varer.
- Ta med alle varer, også det som ikke er mat (husholdning, gaver, lyspærer o.l.).
- Kort, tydelig varenavn med stor forbokstav, slik man leter etter det i butikken (f.eks. «Seterrømme», «Kransekakemasse»).
- Et tall som betyr antall («Meierismør 3», «Granateple 2 stk», «2 lime») blir antall.
- Et tall som betyr størrelse eller vekt («søtpotet 700 gram», «800 G torskeloins», «kransekakemasse 1.0» = 1 kg) blir notat, og antall er 1.
- Detaljer som merke, størrelse, «god dato», «gjerne billigmerke» eller hvilken butikk, blir notat.
- Samme vare flere ganger slås sammen, og antallene legges sammen («bananer 3 stk» + «Bananer 5 stk» = Bananer, 8).
Svar KUN med ett JSON-objekt:
{"varer": [{"navn": varenavn, "antall": heltall, "notat": kort tekst eller null, "avdeling": en av ${AVDELINGER}}]}`;
}

type Ingrediens = { i: number; navn: string };
type LagerVare = { id: string; navn: string; merke?: string | null; kategori?: string | null; sted?: string; andel?: number };

function promptMatch(ingredienser: Ingrediens[], lager: LagerVare[], avvist: { ingrediens: string; vare: string }[]) {
  return `Du skal finne ut hvilke ingredienser i en oppskrift en familie allerede har hjemme.
Ingredienser:
${ingredienser.map((x) => `${x.i}: ${x.navn}`).join("\n")}
Varer i lageret:
${lager.map((l) => `- id=${l.id} | ${l.navn}${l.merke ? ` (${l.merke})` : ""} | ${l.kategori ?? ""} | ${Math.round((l.andel ?? 1) * 100)} %`).join("\n") || "(tomt)"}
${avvist.length ? `Familien har sagt at disse IKKE passer:\n${avvist.map((a) => `- «${a.vare}» er ikke «${a.ingrediens}»`).join("\n")}` : ""}
Regler:
- En lagervare passer bare hvis den ER ingrediensen og kan brukes slik oppskriften mener, med vanlige varianter av samme vare:
  melk passer med lettmelk, helmelk og ekstra lett; smør med meierismør; løk med gul løk; hvetemel med vanlig hvetemel; hermetiske tomater med hakkede tomater på boks.
- At navnet inneholder samme ord er IKKE nok. Eksempler som ikke passer: kondensert melk til melk, saltlakris til salt, stekt løk til løk,
  sjokoladepålegg til smør, sammalt hvetemel til hvetemel, hvite bønner i tomatsaus til hermetiske tomater, olivenolje til nøytral olje.
- Ferske urter og grønnsaker er ikke det samme som tørket krydder: «Rosmarin, fersk» eller fersk persille passer ikke med tørket rosmarin/persille i krydderskuffen,
  og omvendt. Står det «fersk» eller «(frukt og grønt)» ved ingrediensen, krever det en fersk vare.
- Er du i tvil, svar null.
- Passer flere, velg den som er åpnet eller har minst igjen.
Svar KUN med ett JSON-objekt:
{"treff": [{"i": ingrediensens nummer, "id": id fra lageret eller null}]}`;
}

// Hent tekstinnholdet på en oppskriftsside. Bare vanlige nettadresser.
async function hentSide(url: string): Promise<string> {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Ugyldig lenke");
  const svar = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 Spiskammers" }, redirect: "follow" });
  if (!svar.ok) throw new Error(`Siden svarte ${svar.status}`);
  const html = (await svar.text()).slice(0, 600_000);
  // Mange oppskriftssider har strukturerte data (schema.org/Recipe) – ta dem med først.
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n");
  const tekst = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  return `${ld.slice(0, 15_000)}\n${tekst.slice(0, 25_000)}`;
}

// ---------- Kassalapp: butikker og priser ----------
// Nøkkelen ligger som hemmelighet (KASSALAPP_API_KEY) i Supabase, aldri i appen.
const KASSAL = "https://kassal.app/api/v1";

type PrisVare = { id: string; navn: string; ean?: string | null };

// Kjedekoder skrives litt ulikt for butikker og produkter («KIWI», «kiwi», «MENY_NO», «coop_extra»). Gjør dem like.
const kjede = (k: unknown) => String(k ?? "").toLowerCase().replace(/_no$/, "").replace(/[^a-z0-9]+/g, "_");

async function kassal(sti: string, nøkkel: string): Promise<any> {
  for (let forsøk = 0; forsøk < 3; forsøk++) {
    const svar = await fetch(`${KASSAL}${sti}`, { headers: { Authorization: `Bearer ${nøkkel}`, Accept: "application/json" } });
    if (svar.status === 429) { await new Promise((r) => setTimeout(r, 1000 * (Number(svar.headers.get("retry-after")) || 2))); continue; }
    if (svar.status === 404) return null;
    if (!svar.ok) throw new Error(`Kassalapp svarte ${svar.status}`);
    return await svar.json();
  }
  throw new Error("Kassalapp: for mange forespørsler");
}

// Priser per kjede for én strekkode.
async function priserForEan(ean: string, nøkkel: string) {
  const r = await kassal(`/products/ean/${encodeURIComponent(ean)}`, nøkkel);
  const produkter = r?.data?.products ?? [];
  const priser: Record<string, { pris: number; navn: string; enhetspris?: number; enhet?: string }> = {};
  for (const p of produkter) {
    const pris = typeof p.current_price === "number" ? p.current_price : p.current_price?.price;
    const k = kjede(p.store?.code ?? p.store?.name);
    if (k && typeof pris === "number" && pris > 0 && (!priser[k] || pris < priser[k].pris)) {
      // Kassalapp oppgir også pris per kg/l der den kjenner vekten.
      const ep = typeof p.current_unit_price === "number" ? p.current_unit_price : p.current_unit_price?.price;
      priser[k] = { pris, navn: p.name, ...(typeof ep === "number" && ep > 0 ? { enhetspris: ep, enhet: String(p.weight_unit ?? "kg").toLowerCase() } : {}) };
    }
  }
  return priser;
}

// Vare uten strekkode: søk på navnet og velg varen flest kjeder fører, med navn som ligner.
async function finnEan(navn: string, nøkkel: string): Promise<string | null> {
  const r = await kassal(`/products?search=${encodeURIComponent(navn)}&size=40&exclude_without_ean=1`, nøkkel);
  const ord = navn.toLowerCase().split(/\s+/).filter((o) => o.length > 2);
  const poeng = new Map<string, number>();
  for (const p of r?.data ?? []) {
    if (!p.ean) continue;
    const n = String(p.name ?? "").toLowerCase();
    const treff = ord.filter((o) => n.includes(o)).length;
    if (ord.length && !treff) continue;
    poeng.set(p.ean, (poeng.get(p.ean) ?? 0) + 1 + treff * 2);
  }
  return [...poeng.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

async function priserForVarer(varer: PrisVare[], nøkkel: string) {
  const ut: Record<string, { ean: string | null; priser: Record<string, { pris: number; navn: string }> }> = {};
  let i = 0;
  // Fire om gangen, så vi holder oss innenfor Kassalapps grenser.
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < varer.length) {
      const v = varer[i++];
      try {
        const ean = v.ean || await finnEan(v.navn, nøkkel);
        ut[v.id] = { ean, priser: ean ? await priserForEan(ean, nøkkel) : {} };
      } catch { ut[v.id] = { ean: v.ean ?? null, priser: {} }; }
    }
  }));
  return ut;
}

// ---------- Onsdagspakken: ukesmeny, uttak ved laging, vurdering av varer og varsler ----------

const UKEDAG = ["", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"];

// Dato, ukedag (1–7) og time i norsk tid.
function norskTid(d = new Date()) {
  const deler = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(d).map((p) => [p.type, p.value]));
  const isodow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(deler.weekday) + 1;
  return { dato: `${deler.year}-${deler.month}-${deler.day}`, isodow, time: Number(deler.hour) % 24 };
}
const plussDager = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ukedagFor = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };

// Gjør en feil fra Claude om til en forståelig melding. Svaret fra Anthropic inneholder aldri nøkkelen.
async function claudeFeil(svar: Response): Promise<string> {
  let melding = "";
  try { melding = String((await svar.json())?.error?.message ?? ""); } catch { /* tomt svar */ }
  if (/credit balance/i.test(melding)) return "Claude-kontoen er tom for kreditt. Fyll på under Billing i Claude Console.";
  if (svar.status === 401) return "API-nøkkelen til Claude er ugyldig eller slettet.";
  if (svar.status === 429) return "For mange forespørsler til Claude akkurat nå. Prøv igjen om et minutt.";
  if (svar.status === 529 || /overloaded/i.test(melding)) return "Claude er overbelastet akkurat nå. Prøv igjen om litt.";
  return `Claude svarte ${svar.status}${melding ? `: ${melding.slice(0, 160)}` : ""}`;
}

// Spør Claude og få JSON tilbake. Kaster en feil uten å røpe nøkkelen.
async function claudeJson(key: string, tekst: string, maxTokens: number) {
  let svar: Response;
  try {
    svar = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [{ role: "user", content: [{ type: "text", text: tekst }] }] }),
    });
  } catch { throw new Error("Fikk ikke kontakt med Claude"); }
  if (!svar.ok) throw new Error(await claudeFeil(svar));
  const data = await svar.json();
  if (data.stop_reason === "max_tokens") throw new Error("Svaret fra Claude ble for langt");
  const t: string = (data.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Svaret var ikke JSON");
  return JSON.parse(m[0]);
}

const MENYREGLER = `- Sunn, næringsrik og proteinrik hverdagsmat. Minst mulig ultraprosessert mat: lag fra bunnen med råvarer, ikke ferdigretter, pølser eller ferdigsauser.
- Fisk minst to dager i uka.
- Bruk det familien har hjemme først: kjøtt, fisk og ferdigretter i FRYSEREN skal brukes før noe nytt kjøpes, og ferskvarer som snart går ut prioriteres.
- "mangler" skal aldri inneholde noe som finnes i lageret (f.eks. ikke kjøpe kjøttdeig, laks eller torsk når det ligger i fryseren). Tin fra fryseren i stedet.
- Bland favoritter og nye retter.
- Mandag–onsdag skal være raske, gjerne bygget på det som preppes søndag.
- Torsdag lages det ikke middag: velg en hjemmelaget ferdigrett fra fryseren (f.eks. lasagne, fiskegrateng, lapskaus) eller noe som ble prepet søndag. Ingenting skal kjøpes til torsdag.
- Søndag er prepdag og dag for en bedre middag (steik, stor gryte o.l.).
- Mengdene skal passe antall personer den dagen.`;

type MenyDag = { dato: string; antall: number; type: string };

function dagTekst(d: MenyDag) {
  const merknad = d.type === "ferdig" ? "INGEN MATLAGING – noe ferdig prepet som bare varmes opp"
    : d.type === "sondag" ? "PREPDAG og bedre middag" : "vanlig middag";
  return `- ${d.dato} ${UKEDAG[ukedagFor(d.dato)]} | ${d.antall} personer | ${merknad}`;
}

type LagerRad = { navn: string; kategori?: string | null; sted?: string; andel?: number; holdbarhet?: string | null };

// Lageret gruppert og kompakt, så hele lageret får plass: fryser og kjøleskap med antall og dato,
// tørrvarer bare som navneliste. Godteri, drikke og husholdning tas ikke med.
function lagerTekst(lager: LagerRad[]) {
  const bort = new Set(["sotsaker", "drikke", "ikke_mat"]);
  const grupper = new Map<string, { navn: string; kategori: string; sted: string; antall: number; andel: number; dato: string | null }>();
  for (const l of lager) {
    if (!l.navn || bort.has(l.kategori ?? "") || l.sted === "husholdning") continue;
    const k = `${l.sted}|${l.navn.toLowerCase()}`;
    const g = grupper.get(k) ?? { navn: l.navn, kategori: l.kategori ?? "", sted: l.sted ?? "", antall: 0, andel: 0, dato: null };
    g.antall++; g.andel += Number(l.andel ?? 1);
    if (l.holdbarhet && (!g.dato || l.holdbarhet < g.dato)) g.dato = l.holdbarhet;
    grupper.set(k, g);
  }
  const alle = [...grupper.values()];
  const linjer = (sted: string) => alle.filter((g) => g.sted === sted)
    .map((g) => `- ${g.navn} (${g.kategori}) ${g.antall > 1 ? `${g.antall} stk` : `${Math.round(g.andel * 100)} %`}${g.dato ? `, holdbar til ${g.dato}` : ""}`).join("\n");
  const navn = (sted: string) => alle.filter((g) => g.sted === sted).map((g) => g.navn).join(", ");
  return `FRYSER (bruk dette – middagsråvarer og ferdigretter dere allerede har):
${linjer("fryser") || "(tomt)"}
KJØLESKAP:
${[linjer("kjoleskap"), linjer("kjoleskap_kjeller")].filter(Boolean).join("\n") || "(tomt)"}
Tørrvarer, hermetikk og krydder (bod/skap/skuffe): ${[navn("bod"), navn("skap"), navn("skuffe")].filter(Boolean).join(", ") || "(tomt)"}`;
}

// Hele det aktive lageret (PostgREST gir høyst 1000 rader per kall).
async function hentMenyLager(db: any, husstandId: string): Promise<LagerRad[]> {
  const ut: LagerRad[] = [];
  for (let fra = 0; fra < 5000; fra += 1000) {
    const { data } = await db.from("pakning").select("andel, holdbarhet, sted, produkt:produkt_id(navn, kategori)")
      .eq("husstand_id", husstandId).eq("status", "aktiv").range(fra, fra + 999);
    for (const p of data ?? []) ut.push({ navn: p.produkt?.navn, kategori: p.produkt?.kategori, sted: p.sted, andel: Number(p.andel), holdbarhet: p.holdbarhet });
    if ((data ?? []).length < 1000) break;
  }
  return ut;
}

// Menyen lages kort (bare retter og hva som mangler); full oppskrift hentes når dagen åpnes.
const MENY_KORT = `"rett": navn, "hvorfor": maks 12 ord, "fisk": true/false, "tid_min": heltall,
 "bruker": [maks 4 viktigste lagervarer], "mangler": [maks 8 ting som må kjøpes, med mengde, f.eks. "600 g torskefilet" – ikke basisvarer som salt, olje, mel, krydder]`;

function promptDagOppskrift(d: MenyDag & { rett: string; hvorfor?: string }, lager: Parameters<typeof lagerTekst>[0]) {
  return `Skriv oppskriften på «${d.rett}» til en norsk familie, ${d.antall} personer.
${d.hvorfor ? `Tanken bak: ${d.hvorfor}` : ""}
${d.type === "ferdig" ? "Dette er en dag uten matlaging: bare oppvarming av noe ferdig prepet." : ""}
Lag fra bunnen, sunt og proteinrikt. Maks 6 korte steg.
Dette har de hjemme (bruk det):
${lagerTekst(lager)}
Svar KUN med ett JSON-objekt: {"porsjoner": ${d.antall}, "tid_min": heltall,
 "ingredienser": [{"navn", "mengde": tall eller null, "enhet": "g", "kg", "ml", "dl", "l", "ss", "ts", "stk", "pk", "boks", "fedd" eller null, "basis": true for salt/pepper/olje/vann/mel/sukker}],
 "fremgangsmate": [korte steg]}`;
}

function promptUkesmeny(dager: MenyDag[], lager: Parameters<typeof lagerTekst>[0], favoritter: string[], nylig: string[], ønske?: string) {
  return `Du lager ukesmeny (middager) for en norsk familie. Dagens dato er ${idag()}.
Dagene:
${dager.map(dagTekst).join("\n")}
Regler:
${MENYREGLER}
${favoritter.length ? `Favorittretter: ${favoritter.join(", ")}.` : ""}
${nylig.length ? `Ikke gjenta disse fra de siste ukene: ${nylig.join(", ")}.` : ""}
${ønske ? `Familiens ønske denne uka: ${ønske}` : ""}
${dager.some((d) => d.type === "sondag") ? "" : "Søndag er ikke med, så det blir ingen søndagsprep: svar med tom prep-liste."}
Fisk-regelen gjelder for hele uka: med færre dager, minst én fiskemiddag hvis det er tre dager eller flere.
Dette har de hjemme:
${lagerTekst(lager)}
Svar KUN med ett kompakt JSON-objekt (ingen forklaring utenfor JSON, ingen ingredienslister eller fremgangsmåte):
{"dager": [{"dato": "ÅÅÅÅ-MM-DD", "type": "middag", "ferdig" eller "sondag", ${MENY_KORT}}],
 "prep": [maks 5: {"oppgave": kort beskrivelse av noe som lages søndag, "til": hvilken dag eller rett det er til}]}`;
}

function promptByttDag(dag: MenyDag, lager: Parameters<typeof lagerTekst>[0], unngå: string[], ønske: string | null) {
  return `Foreslå én ny middag til en norsk familie.
${dagTekst(dag)}
Regler:
${MENYREGLER}
Ikke foreslå: ${unngå.join(", ") || "–"}.
${ønske ? `Ønske: ${ønske}` : ""}
Dette har de hjemme:
${lagerTekst(lager)}
Svar KUN med ett JSON-objekt: {"dato": "${dag.dato}", "type": "${dag.type}", ${MENY_KORT}}`;
}

type PlanPakning = { id: string; navn: string; mengde?: number | null; enhet?: string | null; andel?: number; stykkvis?: boolean; stk?: number };

function promptUttakPlan(rett: string, porsjoner: number, ingredienser: string[], pakninger: PlanPakning[]) {
  return `En familie har nettopp laget «${rett}» til ${porsjoner} personer med disse ingrediensene:
${ingredienser.map((t, i) => `${i}: ${t}`).join("\n")}
Pakninger fra lageret som ble brukt:
${pakninger.map((p) => p.stykkvis
    ? `- id=${p.id} | ${p.navn} | stykkvare | ${p.stk ?? 1} stk igjen`
    : `- id=${p.id} | ${p.navn} | ${p.mengde ? `${p.mengde} ${p.enhet ?? ""}` : "ukjent størrelse"} | ${Math.round((p.andel ?? 1) * 100)} % igjen`).join("\n")}
Regn ut hvor mye som er igjen i hver pakning etterpå. Bruk åpnede pakninger (under 100 %) først.
Ikke trekk for små mengder som krydder, ss, ts eller en klype. Er størrelsen ukjent, gjør et fornuftig anslag.
Svar KUN med ett JSON-objekt:
{"uttak": [{"id": pakningens id, "igjen": 0 til 1 for vanlige pakninger, eller "stk": antall stk som ble brukt for stykkvarer}]}
Pakninger som ikke ble brukt, utelates.`;
}

function promptKlassifiser(varer: { id: string; navn: string; kategori?: string | null }[]) {
  return `Vurder disse varene fra en norsk husholdning:
${varer.map((v) => `- id=${v.id} | ${v.navn} | ${v.kategori ?? ""}`).join("\n")}
For hver vare:
- "prosessering": "ravare" (uprosessert eller minimalt bearbeidet: frukt, grønt, kjøtt, fisk, egg, melk, mel, ris, havregryn),
  "bearbeidet" (f.eks. ost, smør, brød, hermetiske tomater, røkt fisk), "ultra" (ultraprosessert: ferdigretter, pølser, brus, godteri, chips,
  søte frokostblandinger, ferdigsauser, kjeks), eller null for ting som ikke er mat.
- "proteinrik": true hvis varen er en god proteinkilde (kjøtt, fisk, egg, belgfrukter, kesam, cottage cheese, gresk yoghurt o.l.).
- "forbruksvare": true for husholdningsvarer som brukes opp jevnlig (vaskemiddel, oppvaskmiddel, tørkerull, toalettpapir, poser, folie, bakepapir).
- "apnet_dager": hvor mange dager varen holder seg i kjøleskapet etter åpning (f.eks. leverpostei 4, tacosaus 7, rømme 5, syltetøy 30),
  eller null når det ikke er relevant (tørrvarer, frukt og grønt, husholdningsvarer).
- "sunnere_alt": bare for "ultra": et konkret, sunnere alternativ på norsk med maks 8 ord. Ellers null.
Svar KUN med ett JSON-objekt: {"varer": [{"id", "prosessering", "proteinrik", "forbruksvare", "apnet_dager", "sunnere_alt"}]}`;
}

// Data for menyen hentes fra databasen, slik at både appen og onsdagsjobben kan lage den.
async function lagUkesmeny(db: any, h: { id: string; handledag?: number; middag_antall?: Record<string, number> }, key: string,
  valgte?: { dato: string; antall: number }[], ønske?: string) {
  const nå = norskTid();
  const handledag = h.handledag ?? 4;
  // Menyen starter på neste handledag (i morgen når den lages onsdag).
  let fra = plussDager(nå.dato, 1);
  while (ukedagFor(fra) !== handledag) fra = plussDager(fra, 1);
  // Bare dagene familien har bedt om hjelp til (eller hele uka hvis ingen er valgt).
  const alleDager: MenyDag[] = Array.from({ length: 7 }, (_, i) => {
    const dato = plussDager(fra, i); const d = ukedagFor(dato);
    const valgt = valgte?.find((v) => v.dato === dato);
    return { dato, antall: Number(valgt?.antall ?? h.middag_antall?.[String(d)] ?? 4), type: d === 4 ? "ferdig" : d === 7 ? "sondag" : "middag" };
  });
  const dager = valgte?.length ? alleDager.filter((d) => valgte.some((v) => v.dato === d.dato)) : alleDager;
  const [lager, { data: fav }, { data: gamle }] = await Promise.all([
    hentMenyLager(db, h.id),
    db.from("oppskrift").select("navn").eq("husstand_id", h.id).eq("favoritt", true).limit(40),
    db.from("ukesmeny").select("dager").eq("husstand_id", h.id).lt("fra", fra).order("fra", { ascending: false }).limit(2),
  ]);
  const nylig = (gamle ?? []).flatMap((m: any) => (m.dager ?? []).map((d: any) => d.rett)).filter(Boolean);
  const r = await claudeJson(key, promptUkesmeny(dager, lager, (fav ?? []).map((f: any) => f.navn), nylig, ønske), 2500 + 700 * dager.length);
  const ut = dager.map((d) => ({ ...d, ...((r.dager ?? []).find((x: any) => x.dato === d.dato) ?? {}), antall: d.antall }));
  const { data, error } = await db.from("ukesmeny")
    .upsert({ husstand_id: h.id, fra, dager: ut, prep: r.prep ?? [], status: "forslag", laget: new Date().toISOString() }, { onConflict: "husstand_id,fra" })
    .select().single();
  if (error) throw new Error(error.message);
  return data;
}

// ---------- Varsler (Web Push) ----------
// VAPID-nøklene lages første gang og lagres i app_nokkel, som bare serveren kan lese.
async function vapid(admin: any) {
  const { data } = await admin.from("app_nokkel").select("navn, verdi").in("navn", ["vapid_offentlig", "vapid_privat"]);
  const finnes = Object.fromEntries((data ?? []).map((r: any) => [r.navn, r.verdi]));
  if (finnes.vapid_offentlig && finnes.vapid_privat) return { offentlig: finnes.vapid_offentlig, privat: finnes.vapid_privat };
  const k = webpush.generateVAPIDKeys();
  await admin.from("app_nokkel").upsert([{ navn: "vapid_offentlig", verdi: k.publicKey }, { navn: "vapid_privat", verdi: k.privateKey }]);
  return { offentlig: k.publicKey, privat: k.privateKey };
}

async function sendVarsel(admin: any, husstandId: string, varsel: { tittel: string; tekst: string; fane?: string }) {
  const n = await vapid(admin);
  webpush.setVapidDetails("https://spiskammers.vercel.app", n.offentlig, n.privat);
  const { data: abo } = await admin.from("push_abonnement").select("id, abonnement").eq("husstand_id", husstandId);
  let sendt = 0;
  for (const a of abo ?? []) {
    try {
      await webpush.sendNotification(a.abonnement, JSON.stringify(varsel), { TTL: 60 * 60 * 12 });
      sendt++;
    } catch (e) {
      // Utløpte abonnement (telefonen er byttet eller varsler slått av) fjernes.
      const kode = (e as { statusCode?: number }).statusCode;
      if (kode === 404 || kode === 410) await admin.from("push_abonnement").delete().eq("id", a.id);
    }
  }
  return sendt;
}

// Kjøres hver hele time fra databasen. Dagen før handledag kl. 15: lag ukesmeny og send påminnelser.
// Onsdagen nærmest 12. januar: da skal det midlertidige kjøleskapet i kjelleren tømmes.
function kjellerFrist(iso: string) {
  const år = Number(iso.slice(5, 7)) === 12 ? Number(iso.slice(0, 4)) + 1 : Number(iso.slice(0, 4));
  const jan12 = `${år}-01-12`;
  let diff = 3 - ukedagFor(jan12);
  if (diff > 3) diff -= 7;
  if (diff < -3) diff += 7;
  return plussDager(jan12, diff);
}

async function onsdagsjobb(admin: any, key: string) {
  const nå = norskTid();
  const { data: husstander } = await admin.from("husstand").select("id, handledag, middag_antall");
  const logg: string[] = [];
  for (const h of husstander ?? []) {
    if (nå.dato === kjellerFrist(nå.dato) && nå.time >= 15) {
      const { data: sendt } = await admin.from("varsel_logg").select("type").eq("husstand_id", h.id).eq("type", "kjeller").eq("dato", nå.dato);
      if (!sendt?.length) {
        await admin.from("varsel_logg").insert({ husstand_id: h.id, type: "kjeller", dato: nå.dato });
        const { count } = await admin.from("pakning").select("id", { count: "exact", head: true })
          .eq("husstand_id", h.id).eq("status", "aktiv").eq("sted", "kjoleskap_kjeller");
        await sendVarsel(admin, h.id, {
          tittel: "Tøm kjøleskapet i kjelleren",
          tekst: count ? `${count} ${count === 1 ? "vare står" : "varer står"} der fortsatt. Flytt dem til kjøleskapet i appen.` : "Det står ingenting der lenger – kjøleskapet kan tas ned.",
          fane: "lager",
        });
        logg.push(`${h.id}: kjeller=${count ?? 0}`);
      }
    }
    const dagFør = (h.handledag ?? 4) === 1 ? 7 : (h.handledag ?? 4) - 1;
    if (nå.isodow !== dagFør || nå.time < 15) continue;
    const { data: gjort } = await admin.from("varsel_logg").select("type").eq("husstand_id", h.id).eq("type", "onsdag").eq("dato", nå.dato);
    if (gjort?.length) continue;
    // Merk først, så en treg kjøring ikke gir doble varsler.
    await admin.from("varsel_logg").insert({ husstand_id: h.id, type: "onsdag", dato: nå.dato });
    // Ingen meny lages automatisk (det kostet mye og ble lite brukt): familien velger dager selv.
    const { data: sjekk } = await admin.rpc("forbrukssjekk_for", { p_h: h.id });
    const n = (sjekk ?? []).length;
    await sendVarsel(admin, h.id, { tittel: "Trenger dere middagshjelp neste uke?", tekst: "Velg dagene og hvor mange som spiser, så lager Claude forslag.", fane: "kokebok" });
    await sendVarsel(admin, h.id, {
      tittel: "Sjekk handlelisten før i morgen",
      tekst: n ? `${n} forbruksvarer bør sjekkes: ${(sjekk ?? []).slice(0, 3).map((s: any) => s.navn).join(", ")}${n > 3 ? " …" : ""}` : "Er det noe som mangler på listen?",
      fane: "handle",
    });
    logg.push(`${h.id}: forbruk=${n}`);
  }
  return logg;
}

// Supabase gir funksjonen prosjektets offentlige nøkkel, enten som gammel anon-nøkkel eller ny publishable-nøkkel.
function offentligNøkkel(): string {
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (anon) return anon;
  try {
    const v = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    return String(Object.values(v)[0] ?? "");
  } catch {
    return "";
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ feil: "Bruk POST" }, 405);

  // Onsdagsjobben kalles fra databasen med et eget passord (x-cron), ikke av en innlogget bruker.
  const URL_ = Deno.env.get("SUPABASE_URL")!;
  const admin = () => createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const cron = req.headers.get("x-cron");
  if (cron) {
    const db = admin();
    const { data: k } = await db.from("app_nokkel").select("verdi").eq("navn", "cron").single();
    if (!k?.verdi || k.verdi !== cron) return json({ feil: "Nei" }, 401);
    try { return json({ resultat: await onsdagsjobb(db, (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim()) }); }
    catch (e) { return json({ feil: (e as Error).message }, 500); }
  }

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, offentligNøkkel(), { auth: { persistSession: false } });
  const { data: bruker, error: authFeil } = await sb.auth.getUser(token);
  if (authFeil || !bruker?.user) return json({ feil: "Ikke innlogget" }, 401);

  let input: { modus: string; ingredienser?: Ingrediens[]; lagervarer?: LagerVare[]; avvist?: { ingrediens: string; vare: string }[]; bilde?: string; tekst?: string; url?: string; lager?: LagerLinje[]; favoritter?: string[]; ønske?: string; antall?: number; mediaType?: string; ean?: string | null; kandidater?: Kandidat[]; beholdere?: Beholder[]; kurv?: KurvVare[] };
  try { input = await req.json(); } catch { return json({ feil: "Ugyldig forespørsel" }, 400); }

  // Kassalapp-modusene trenger ikke Claude.
  if (input?.modus === "butikker" || input?.modus === "priser") {
    const nøkkel = (Deno.env.get("KASSALAPP_API_KEY") ?? "").trim();
    if (!/^[A-Za-z0-9|_.-]{20,}$/.test(nøkkel)) return json({ feil: "KASSALAPP_API_KEY mangler eller har feil format i Supabase" }, 500);
    const inn = input as unknown as { lat?: number; lng?: number; km?: number; varer?: PrisVare[] };
    try {
      if (input.modus === "butikker") {
        const r = await kassal(`/physical-stores?lat=${Number(inn.lat)}&lng=${Number(inn.lng)}&km=${Math.min(Number(inn.km) || 10, 50)}&size=100`, nøkkel);
        const butikker = (r?.data ?? []).map((b: any) => ({
          id: b.id, navn: b.name, kjede: kjede(b.group ?? b.chain),
          adresse: typeof b.address === "string" ? b.address : [b.address?.street, b.address?.zip, b.address?.city].filter(Boolean).join(", "),
          // Postnummeret kan ligge i adressen eller i egne felt; let i hele butikkposten.
          postnr: JSON.stringify(b).match(/\b(9300|9303)\b/)?.[0] ?? (String(b.zip ?? b.postal_code ?? b.address?.zip ?? "") || null),
        }));
        return json({ resultat: { butikker } });
      }
      const varer = (inn.varer ?? []).filter((v) => v?.id && v?.navn).slice(0, 80);
      return json({ resultat: { varer: await priserForVarer(varer, nøkkel) } });
    } catch (e) {
      console.error(`${input.modus}: ${(e as Error).message}`);
      return json({ feil: (e as Error).message }, 502);
    }
  }

  const key = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
  if (!key) return json({ feil: "ANTHROPIC_API_KEY mangler i Supabase" }, 500);
  // En gyldig nøkkel er én sammenhengende tekst som starter med sk-ant-. Sjekk før bruk, så nøkkelen aldri havner i en feilmelding.
  if (!/^sk-ant-[A-Za-z0-9_-]+$/.test(key)) {
    return json({ feil: "ANTHROPIC_API_KEY i Supabase har feil format. Lim inn bare nøkkelen (sk-ant-…), uten annen tekst." }, 500);
  }

  // ---------- Moduser som bruker databasen som den innloggede brukeren ----------
  if (["vapid", "test_varsel", "ukesmeny", "bytt_dag", "dag_oppskrift", "uttak_plan", "klassifiser"].includes(input?.modus)) {
    const db = createClient(URL_, offentligNøkkel(), { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: h } = await db.from("husstand").select("id, handledag, middag_antall").single();
    if (!h) return json({ feil: "Fant ikke husstanden" }, 400);
    const inn = input as any;
    try {
      if (input.modus === "vapid") return json({ resultat: { nøkkel: (await vapid(admin())).offentlig } });
      if (input.modus === "test_varsel") {
        const n = await sendVarsel(admin(), h.id, { tittel: "Spiskammers", tekst: "Varsler virker på denne telefonen.", fane: "mer" });
        return json({ resultat: { sendt: n } });
      }
      if (input.modus === "ukesmeny") {
        const valgte = Array.isArray(inn.dager) ? inn.dager.slice(0, 7).map((d: any) => ({ dato: String(d.dato), antall: Math.max(1, Math.min(12, Number(d.antall) || 4)) })) : undefined;
        return json({ resultat: await lagUkesmeny(db, h, key, valgte, inn.ønske ? String(inn.ønske).slice(0, 200) : undefined) });
      }
      if (input.modus === "bytt_dag") {
        const r = await claudeJson(key, promptByttDag(inn.dag, await hentMenyLager(db, h.id), (inn.unngå ?? []).slice(0, 30), inn.ønske ?? null), 3000);
        return json({ resultat: r });
      }
      if (input.modus === "dag_oppskrift") {
        return json({ resultat: await claudeJson(key, promptDagOppskrift(inn.dag, await hentMenyLager(db, h.id)), 4000) });
      }
      if (input.modus === "uttak_plan") {
        const r = await claudeJson(key, promptUttakPlan(String(inn.rett ?? ""), Number(inn.porsjoner) || 4, (inn.ingredienser ?? []).slice(0, 60), (inn.pakninger ?? []).slice(0, 80)), 2000);
        return json({ resultat: r });
      }
      if (input.modus === "klassifiser") {
        const r = await claudeJson(key, promptKlassifiser((inn.varer ?? []).slice(0, 80)), 6000);
        return json({ resultat: r });
      }
    } catch (e) {
      return json({ feil: (e as Error).message }, 502);
    }
  }

  const utenBilde = input?.modus === "middag" || input?.modus === "match" || (input?.modus === "liste" && input.tekst) || (input?.modus === "oppskrift" && (input.tekst || input.url));
  if (!input?.bilde && !utenBilde) return json({ feil: "Bilde mangler" }, 400);

  let sidetekst: string | null = null;
  if (input.modus === "oppskrift" && input.url) {
    try { sidetekst = await hentSide(input.url); }
    catch (e) { return json({ feil: `Fikk ikke hentet oppskriften fra lenken (${(e as Error).message}). Lim inn teksten i stedet.` }, 502); }
  }

  const prompt = input.modus === "liste" ? promptListe(String(input.tekst || "(handlelisten står på bildet)").slice(0, 20_000))
    : input.modus === "match" ? promptMatch((input.ingredienser ?? []).slice(0, 60), (input.lagervarer ?? []).slice(0, 250), (input.avvist ?? []).slice(0, 100))
    : input.modus === "middag"
    ? promptMiddag((input.lager ?? []).slice(0, 250), (input.favoritter ?? []).slice(0, 40), (input.ønske ?? "").slice(0, 300) || null, Math.min(Math.max(input.antall ?? 3, 1), 5))
    : input.modus === "oppskrift" ? promptOppskrift(sidetekst ?? (input.tekst ? input.tekst.slice(0, 30_000) : null))
    : input.modus === "kvittering" ? promptKvittering((input.kurv ?? []).slice(0, 150))
    : input.modus === "uttak" ? promptUttak(input.ean ?? null, (input.kandidater ?? []).slice(0, 300))
    : promptVare(input.ean ?? null, (input.beholdere ?? []).slice(0, 50));

  const mediaType = input.mediaType ?? "image/jpeg";
  const kilde = !input.bilde ? null : mediaType === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.bilde } }
    : { type: "image", source: { type: "base64", media_type: mediaType, data: input.bilde } };

  let svar: Response;
  try {
    svar = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: input.modus === "middag" || input.modus === "liste" ? 6000 : input.modus === "kvittering" ? 16000 : input.modus === "oppskrift" ? 4000 : input.modus === "match" ? 3000 : 1200,
        messages: [{ role: "user", content: [...(kilde ? [kilde] : []), { type: "text", text: prompt }] }],
      }),
    });
  } catch {
    // Ikke logg eller returner selve feilen: den kan inneholde nøkkelen.
    return json({ feil: "Fikk ikke kontakt med Claude. Prøv igjen om litt." }, 502);
  }

  if (!svar.ok) {
    const feil = await claudeFeil(svar);
    console.error(`${input?.modus}: ${feil}`);
    return json({ feil }, 502);
  }
  const data = await svar.json();
  if (data.stop_reason === "max_tokens") {
    console.error(`${input?.modus}: svaret ble for langt`);
    return json({ feil: "Svaret fra Claude ble for langt. Prøv å ta kvitteringen i to deler." }, 502);
  }
  const tekst: string = (data.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
  const m = tekst.match(/\{[\s\S]*\}/);
  if (!m) return json({ feil: "Svaret var ikke JSON", detalj: tekst.slice(0, 300) }, 502);
  try {
    return json({ resultat: JSON.parse(m[0]), bruk: data.usage });
  } catch {
    return json({ feil: "Kunne ikke lese svaret", detalj: tekst.slice(0, 300) }, 502);
  }
});
