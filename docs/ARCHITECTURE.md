# Architektúra és kódtérkép

Ez a leírás segít eligazodni a kódban: milyen nyelven készült, melyik fájl mire való, és hogyan számol a kalkulátor és a FIT-elemző. Érdemes a GitHubon a kód mellett nyitva tartani.

A projekt felépítése, nyelvei és eszközei ugyanazok, mint a [Swim FIT Mergeré](https://github.com/rumpleristvan/swim-fit-merger/blob/main/docs/ARCHITECTURE.md): **TypeScript**, HTML, CSS, a **Vite** fordít, a **Vitest** tesztel, a **GitHub Actions** ellenőriz és tesz ki a **GitHub Pagesre**, és az egész egy telepíthető **PWA**. Ha ott már átnézted az 1., 6–9. pontot, itt elég a 3–5. pont.

## 1. Rétegek

```mermaid
flowchart TD
  UI["src/ui/ — felület<br/>main.ts, style.css"] --> CALC["src/calc/calc.ts — kalkulátor (tiszta számítás)"]
  UI --> AN["src/analysis/runwalk.ts — FIT futás–séta elemzés"]
  UI --> FIT
  AN --> FIT["src/fit/fit.ts — FIT olvasó (a Swim FIT Mergerből átvéve)"]
  TESTS["tests/"] --> CALC
  TESTS --> AN
```

A **kalkulátor** (`calc.ts`) semmit nem tud a FIT fájlokról, és a **FIT-elemző** sem tud a kalkulátorról. A kettőt a felület köti össze az „Átvétel a kalkulátorba” gombbal: az elemzés eredményéből (futó- és sétahossz, két tempó) kitölti a kalkulátor mezőit.

## 2. Mappaszerkezet

```
index.html                 az oldal HTML-je: két fül (Kalkulátor, FIT elemzés), haladó rész, táblázatok, leírás
src/
  calc/calc.ts             a kalkulátor: modell, célidő, szükséges tempó/arány, táblázatok, beolvasás/formázás
  analysis/runwalk.ts      FIT futás–séta elemzés: szakaszok, tempók, pulzus
  fit/fit.ts               FIT olvasó/író (azonos a Swim FIT Merger fájljával)
  ui/main.ts               a felület logikája
  ui/style.css             megjelenés
public/                    manifest, service worker, ikonok (mint a Swim FIT-nél)
tests/
  helpers/synth.ts         kitalált Apple Watch futásfájlok előállítása
  unit/calc.test.ts        alapszámítások, beolvasás
  unit/advanced.test.ts    felvezetés, séták kihagyása, számítások ezekkel
  unit/analysis.test.ts    FIT-elemzés szintetikus fájlokon
  unit/fit.test.ts         FIT olvasó
  regression/real-runs.test.ts  a két valódi futás (nov. 9., 18.) – csak helyben fut
```

## 3. A kalkulátor modellje (`src/calc/calc.ts`)

### Egységek

Belül minden **méter**, **másodperc** és **másodperc/km** (tempó). Az 5:45-ös tempó tehát `345`, a félmaraton `21097.5`. A kijelzéshez a `fmtDur()` és `fmtPace()` alakítja vissza „5:45”, „2:15:00” formára, a beíráshoz a `parseClock()`, `parsePace()`, `parseTotal()` olvas be (elfogad „5:45”-öt, „5,5”-öt, „2:15”-öt is). A `parseTotal()` a táv alapján dönti el, hogy az „a:bb” óra:perc vagy perc:másodperc: félmaratonon a „2:15” 2 óra 15 perc, 5 km-en a „25:00” 25 perc.

### A terv (`Plan`)

```ts
{ distance, runSec, walkSec, runPace, walkPace,   // alap: táv, futás/séta hossza, két tempó
  leadIn?, leadInPace?, skipEvery? }              // haladó: felvezetés, lassabb felvezető tempó, minden N-edik séta kihagyása
```

### Szakaszsorozat: `steps()`

A modell lelke egy **generátor függvény** (`function*`): sorban, igény szerint „gyártja” a szakaszokat, végtelenül, és a hívó dönti el, mikor áll meg.

```mermaid
flowchart LR
  A["Felvezetés<br/>(ha van)"] --> B["Futás runSec"] --> C{"N-edik séta?<br/>(skipEvery)"}
  C -- nem --> D["Séta walkSec"] --> B
  C -- igen --> E["Átfutott séta<br/>futótempóval"] --> B
```

- **Felvezetés** (`leadIn`, pl. `[3, 2, 1]`): minden *k* számhoz egy (*k*+1)·futás + *k*·séta hosszú futás, majd egy séta. 2:00/1:00-nál: 11′ futás, séta, 8′ futás, séta, 5′ futás, séta.
- **Fő rész**: futás, séta, futás, séta… Ha `skipEvery` = N, minden N-edik sétát futótempóval „átfutunk”.

### Célidő: `finish()`

Végigmegy a `steps()` szakaszain, és összeadja az időt és a távot. Amikor egy szakasz túllépné a célt, csak a maradék távot számolja bele (`dd`), az ahhoz tartozó idővel (`tt`). Ezért **pontos**: a cél eshet egy futás vagy egy séta közepére. Ebből adódik a különbség az egyszerű „táv × átlagtempó” képlethez képest (félmaratonon jellemzően 10–20 mp).

Az eredmény (`Finish`): célidő, átlagtempó, futással és sétával töltött idő és táv, ciklusszám, hogy a cél futás vagy séta közben van-e, a felvezetés hossza, az átfutott séták száma, és az **Apple Watch ismétlésszám** (a felvezetés utáni rész hossza ÷ egy ciklus, felfelé kerekítve).

### Visszafelé számolás: `requiredRunPace()`, `requiredRunSeconds()`

„Milyen tempó kell a 2:15-höz?” – erre nincs egyszerű képlet, ha felvezetés és kihagyás is van. Ezért **felezéses kereséssel** (bisection) dolgozunk: tippelünk egy tempót, kiszámoljuk a `finish()`-sel a célidőt, és ha túl lassú, a gyorsabb felét vizsgáljuk tovább, ha túl gyors, a lassabbat. 50–60 lépés után másodpercre pontos. Mivel a `finish()` számolja ki, a kijelzett célidő mindig pontosan egyezik a beírt céllal (ez a CLAUDE.md egyik szabálya is).

A `requiredRunSeconds()` ugyanígy a futószakasz hosszát keresi (fix tempók és sétahossz mellett). 0-t ad, ha végig sétálva is megvan a célidő, 1-et, ha a legrövidebb futószakasz is elég (az átfutott séták miatt).

### Táblázatok és kiegészítők

| Függvény | Mit ad |
|---|---|
| `ratioTable()` | Ugyanazokkal a tempókkal 1:1, 2:1 … 9:1 és folyamatos futás célideje. |
| `skipTable()` | Kihagyás nélkül, illetve minden 6.–2. séta kihagyásával: célidő és nyereség. |
| `skippedWalkGain()` | Egy átfutott séta értéke: plusz méter (= séta ideje × sebességkülönbség) és kb. másodperc. |
| `leadInTimeline()` | A felvezetés idővonala a kiíráshoz és az órabeállításhoz. |
| `kmSplits()`, `timeAt()` | Kilométerenkénti részidők (minden km-re lefuttatja a `finish()`-t). |
| `validatePlan()` | Ellenőrzi a bemenetet, és magyar hibaüzenetet ad. |

## 4. A FIT-elemzés (`src/analysis/runwalk.ts`)

Bemenet: egy Apple Watch-os futás FIT fájlja (Strava → Export Original). A fő függvény az `analyzeRun()`.

1. **Mérési pontok** (`readRecords()`): idő, pulzus, táv, sebesség másodpercenként.
2. **Szakaszok**:
   - Elsődlegesen a **körökből** (`lapSegments()`): az Apple Watch egyéni edzése minden futó- és sétaszakaszt külön körként ír.
   - Ha a fájlban nincs kör, a **sebességből** (`speedSegments()`): a sebességet 7 mp-es ablakkal simítja, a gyors és lassú részek határát két csoportra bontással (`twoMeansThreshold()`) keresi meg, és a 15 mp-nél rövidebb kilengéseket összevonja. Ilyenkor figyelmeztet, hogy a szakaszok becsültek.
   - Ha a gyors és a lassú szakaszok sebessége alig tér el (`speedRatio()`), vagy a körök egyforma távúak (`equalDistances()`, kilométerenkénti körök), a sebességből keresi a váltakozást; ha ott sincs, **folyamatos futás** (`continuous`).
3. **Melyik a futás, melyik a séta?**
   - Sebesség szerint: a `twoMeansThreshold()` a szakaszok sebességét két csoportra bontja (gyors és lassú), és a kettő közé teszi a határt. A 0,5 m/s alatti szakasz **megállás**: ebből kimarad, és mindig az eltérő szakaszok közé kerül.
   - Időtartam szerint: a gyors szakaszok leggyakoribb hossza a futás (pl. 120 mp), a lassúaké a séta (60 mp). A ±3 mp-en belül egyező szakaszok a „szabályosak” (`standard`).
   - Ami ettől eltér (bemelegítés, folyamatos rész a végén, maradék, szünet), az **eltérő szakasz** (`extras`): külön listázva, a tempókba nem számít bele. Ezért egyezik a nov. 18-i elemzés a korábbi kézi számítással (5:24 / 9:44).
4. **Összesítés** (`phase()`): futás és séta külön: darabszám, idő, táv, tempó, időarányos átlagpulzus.
5. **Pulzus**: szakaszonként átlag/max/kezdő/minimum (`hrStats()`), és a séták alatti pulzusesés (a séta eleji érték mínusz a séta alatti minimum).

Az eredmény (`RunAnalysis`) minden adatot tartalmaz a kártyához, a grafikonhoz és a kalkulátorba való átvételhez.

## 5. A felület (`src/ui/main.ts`)

- **`compute()`** a központ: minden mezőváltozáskor lefut. Beolvassa a tervet (`readPlan()`), a választott mód szerint kiszámolja a célidőt, a szükséges tempót vagy arányt, majd kitölti a nagy számot, a mutatókat, a ciklusrajzot (`drawCycle()`), a táblázatokat (`tables()`) és a haladó részt (`advanced()`: idővonal, hatások, Apple Watch lépések).
- **Összekötött mezők**: a tervezett összidő és az átlagtempó egymásból számolódik (`syncTargetPace()`).
- **Mentés a böngészőben** (`save()` / `load()`): a beírt értékek a `localStorage`-ba kerülnek, így legközelebb is ott vannak. Csak az adott eszközön, a böngészőben tárolódnak.
- **FIT fül**: `acceptFiles()` → `parseFit()` + `analyzeRun()` → `renderRun()` kártyát rajzol (mutatók, grafikon, jegyzetek, „Átvétel a kalkulátorba” gomb).
- A fájlból érkező szövegek (pl. fájlnév) `textContent`-tel kerülnek az oldalra, így nem értelmeződhetnek HTML-ként.

## 6. Tesztek

`npm test` – 47 teszt. A legfontosabbak:

- a pontos modell legfeljebb egy ciklusnyival tér el az átlagolt képlettől, és a futás + séta ideje kiadja a célidőt;
- a szükséges tempó és arány visszaszámolva pontosan a célidőt adja – felvezetéssel és kihagyással is;
- a „3, 2, 1” felvezetés idővonala: 0–11′ futás, 11–12′ séta, 12–20′ futás, …;
- minden 2. séta kihagyása ≈ 5:1-es arány; egy átfutott séta ≈ 71 m ≈ 28 mp (5:45 / 9:44);
- a FIT-elemző felismeri a 2:1-et, a 1:1-et azonos hosszakkal, a végén lévő folyamatos szakaszt, és kör nélküli fájlnál a sebességből becsül;
- a két valódi futásra a korábban kézzel ellenőrzött számokat adja (csak helyben fut).

## 7. Hogyan érdemes olvasni

1. `src/calc/calc.ts` fájl eleji komment, majd `steps()` és `finish()` – ez a modell.
2. `tests/unit/advanced.test.ts` – rövid, olvasható példák a felvezetésre és a kihagyásra.
3. `src/analysis/runwalk.ts` – fájl eleji komment és `analyzeRun()`.
4. `src/ui/main.ts` – `compute()` és `renderRun()`.

### Helyi futtatás

```
git clone https://github.com/rumpleristvan/run-walk-run
cd run-walk-run
npm ci
npm run dev
npm test
```

## 8. Szójegyzék

| Kifejezés | Jelentés |
|---|---|
| Generátor (`function*`, `yield`) | Olyan függvény, amely egyenként, kérésre adja vissza az elemeket – itt a szakaszokat –, így végtelen sorozatot is le lehet írni. |
| Felezéses keresés (bisection) | Egy ismeretlen érték megkeresése úgy, hogy a lehetséges tartományt lépésenként megfelezzük. |
| Medián | A sorba rendezett értékek közül a középső; a kiugró értékek kevésbé torzítják, mint az átlagot. |
| Két csoportra bontás (2-means) | A számokat két csoportra osztja úgy, hogy mindegyik a saját átlagához legyen közel; itt a gyors és a lassú szakaszokat választja szét. |
| `localStorage` | A böngésző kis, helyi tárolója egy weboldal számára. |
