# Svengelska: mer hävstång från AI

Förslaget från 29 november 2026, och vad som blev av det. Det som är byggt står
med hur det faktiskt fungerar; det som skiljer sig från förslaget står med
varför.

## Var AI används

Svengelska anropar Claude för fem uppdrag, alla genom `claude-call.ts` med ett
JSON-schema:

Anropen går via appens server, som håller nyckeln (`services/backend.ts`, och
«Appens server» i README), eller direkt till Anthropic för den som lagt in en
egen. «Med nyckel» nedan betyder endera.

| Uppdrag | Vad Claude gör | Modell | Ansträngning |
| --- | --- | --- | --- |
| `list` | Skriver en ordlista ur ett tema eller inklistrade glosor, med tre felsvar åt varje håll | Opus 5.5 | medium |
| `followup` | Skriver följdfrågor efter startrundan | Opus 5.5 | low |
| `intro` | Skriver påståendena till startrundan | Haiku 5.5 | low |
| `break` | Skriver avbrott efter en plan som koden gör | Haiku 5.5 | low |
| `hook` | Skriver ett minnesknep till ett envist ord | Haiku 5.5 | low |

**Gränsen som gäller:** AI skriver innehållet runt övningen. Poängen,
tempobaslinjen och repetitionsplanen ligger kvar i vanlig kod, där de går att
mäta och lita på. Samma gräns gäller de nya delarna: koden avgör *när* och
*vad*, Claude skriver texten, och koden kastar det som inte duger.

## Modell per uppdrag — byggt

Det Opus behöver tänka på — listor och följdfrågor — stannar på Opus. Det korta
som skrivs medan någon sveper går till Haiku: snabbare, och en bråkdel av
priset (0,10 $ / 0,50 $ per miljon tokens mot 4 $ / 20 $).

Haiku har ingen reservmodell om den avböjer, och en lista med reservmodeller är
ett fel för den. Reserven skickas därför bara med till Opus. Ett avböjt avbrott
blir ett frö, och ett avböjt minnesknep blir inget knep.

`MAX_TOKENS = 16000` står kvar. Det är ett tak och kostar inget i sig.

## Bredare avbrott — byggt, med ändringar

**Två sorters avbrott, båda sant/falskt.**

| Sort | Exempel | Vad ett «sant» säger |
| --- | --- | --- |
| Upplevelse (som förut) | Jag har byggt en koja | Ett ämne: skogen, verktyg, att bygga |
| Person (nytt) | Jag är oftast ute på helgerna | Trivs ute: exempel kan utspela sig i naturen |
| Person (nytt) | Jag gör gärna saker med händerna | Gör hellre än läser |
| Person (nytt) | Jag pratar med djur jag möter | Exempel kan ha djur i huvudrollen |

**Tolv områden:** ute, sport, musik, skapa, djur, mat, spel, vänner, drömmar,
resor, teknik, hemma (`intro/areas.ts`). Varje område har ett personkort bland
fröna, och varje gammalt frö har fått ett område.

**Koden väljer, inte Claude.**

1. **Brett först, sedan djupare.** Inom ett område kommer personkortet före
   upplevelsekorten. Ett ja på ett personkort grävs i direkt.
2. **Hela livet jämnt.** Nästa kort tas ur området som frågats minst. Ett nej
   på personkortet räknas som frågat dubbelt: området kommer tillbaka, men sist.
3. **Samma regler som förut:** lätt att svepa, inget prov, aldrig namn, adress
   eller skola, och anpassat till åldern.

När Claude skriver avbrott får den en plan — område och sort för varje kort —
och skriver bara texten.

**Ändringar mot förslaget, och varför:**

- **Vanor, inte omdömen.** «Djur är roligare än prylar» och «Jag skrattar ofta
  åt knasiga saker» blev inte kvar. En jämförelse kräver eftertanke, och ett
  omdöme som låter bra säger nästan alla ja till — då säger svaret ingenting.
  Personkorten är skrivna som vanor: «Jag är oftast ute på helgerna».
- **Ingen humor bland områdena.** Startrundan frågar redan «Jag gillar
  ordvitsar och konstiga ord» (draget `playful` i `personality.ts`). Ett
  personkort om samma sak vore en andra profil bredvid den första.
- **Personkort och personlighet hålls isär.** Dragen säger *hur* en lista byggs
  — svårighet, udda ord, felsvar. Personkorten säger *vad* exemplen handlar om.
  Ett ja på ett personkort blir inget ämnesintresse, och personkorten står för
  sig när Claude läser profilen.
- **Ingen sparad slutsats.** Personbilden lagras som svaren, inte som en
  sammanfattning, och beskrivs för Claude vid läsning (`describePerson()`).
  Samma hållning som resten av profilen.
- **Avbrotten kan förklara sig.** Under varje avbrott står en tyst knapp,
  «Varför frågar appen?», som fäller upp en mening om vad svaret används till.

## Minnesknep — byggt, utan bild

1. **Utlösare i kod.** Ett ord är envist när det fått fel eller «vet ej» två
   gånger bland de senaste fem svaren (`isStubborn()`). Då skriver Claude en
   krok i bakgrunden, så att ingen behöver vänta.
2. **Claude skriver kroken.** Den får ordet, vad som gick fel — till exempel
   att eleven tog *although* för *dock* — och personbilden. Den ger tillbaka en
   engelsk mening och dess svenska, högst tolv ord. Har eleven förväxlat ordet
   med ett annat ska meningen göra skillnaden tydlig.
3. **Koden kastar det som inte duger.** En mening som inte innehåller ordet
   sparas inte. Vanliga böjningar godtas («walked», «giving»), oregelbundna inte
   («went» för «go») — hellre ingen krok än en som handlar om något annat.
4. **Visas vid nästa miss.** Kroken visas på ett eget kort direkt efter
   missen, en gång per varv, och bara så länge ordet är envist.

**Inte byggt än:** bilden. Meningen är kroken och fungerar utan bild; en
bild från Gemini (Nano Banana, med samma nyckelmönster som i Italiano) kan
läggas ovanpå. Skicka då bara meningen till Gemini, aldrig personbilden.

**Mät det.** Varje visad krok loggas (`hook.shown`) med hur många gånger den
visats. Jämför hur ofta ett envist ord sitter efter en krok med hur ofta det
sitter utan.

## Listor på rätt nivå — byggt

En vuxen som klarar `although` i startrundan ska inte möta lågstadiets
`sunny = soligt`, och det ska alltid finnas något att börja på.

- **Utan nyckel** säger startsidan det rakt ut när listan ligger två steg
  eller mer under nivån, och erbjuder en väg till en nyckel.
- **Med nyckel** ser AI till att det alltid finns minst tre oprövade listor
  på lagom nivå. Börjar man på en skrivs en ny i bakgrunden. Inbyggda listor
  som är för lätta döljs. Egna listor döljs aldrig.
- **Svåra ord kommer tillbaka oavsett lista.** Det gällde redan: varje varv
  börjar med försenade ord ur hela katalogen, och ett ord som går fel hamnar i
  första lådan och kommer tillbaka nästa varv.
- **Omöjliga kort går att ta bort**, med två tryck: tre prickar i kortets hörn, sedan «Ta bort kort». Glosan försvinner ur varvet,
  repetitionen och listan, och Claude ombeds att inte skriva den igen.

## Övriga idéer — inte byggda

| Idé | Vad den gör | Insats |
| --- | --- | --- |
| Foto av veckans glosor | Fota pappret från skolan; Claude läser det och ger en färdig lista med felsvar. Troligen den idé som gör mest nytta i vardagen. | Medel |
| Höra orden | Appen har inget ljud. Webbläsarens egen röst gratis, eller ElevenLabs med egen nyckel som i Italiano. | Liten till medel |
| Smartare felsvar | Loggen visar vilka falska kort som godtogs. Claude väljer felsvar som prövar just den förväxlingen. | Medel |
| Kort rapport till föräldrar | En gång i veckan blir övningssammanfattningen tre enkla svenska meningar: vad som sitter, vad som är svårt, vad som är värt att öva på. | Liten |
| Bild till minnesknepen | Se ovan. | Liten till medel |

## Nästa steg

- [x] Modell per uppdrag: Haiku för `break`, `intro` och `hook`
- [x] Personkort bland fröna, områdeslista och «brett först, sedan djupare» i kod
- [x] Personbilden i profilen, skickad med till list- och minnesknepsanropen
- [x] Minnesknep: utlösare och Claude-mening
- [x] «Varför frågar appen?» under avbrotten
- [x] För lätta listor: säg det utan nyckel, ersätt dem med nyckel
- [x] Alltid tre oprövade listor på lagom nivå med nyckel
- [x] Kasta omöjliga kort
- [ ] Bild till minnesknepen
- [ ] Foto av glosor in i listskrivaren
- [ ] Mät om minnesknepen hjälper, när det finns loggar att jämföra
