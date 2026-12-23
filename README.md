# Run–Walk–Run kalkulátor

Galloway-féle futás–séta (run–walk–run) kalkulátor: célidő, szükséges futótempó vagy szükséges futás : séta arány egy adott távra, plusz egy korábbi Apple Watch-os futás FIT fájljának elemzése, amelyből a valós futó- és sétatempó egy gombnyomással átvehető a kalkulátorba.

**App:** https://rumpleristvan.github.io/run-walk-run/

Minden a böngészőben történik, a fájlok nem kerülnek fel sehova. Telepíthető (PWA) és offline is működik.

## Kalkulátor

Bemenetek: táv (5 km / 10 km / félmaraton / maraton / egyéni), futó- és sétaszakasz hossza (pl. 2:00 és 1:00), futótempó és sétatempó, valamint a tervezett összidő vagy átlagtempó (a kettő össze van kötve).

Három számítási mód:

| Mód | Mit ad meg | Mit számol |
|---|---|---|
| **Célidőt** | arány + két tempó | célidő, átlagtempó, futás/séta idő és táv |
| **Futótempót** | célidő + arány + sétatempó | a szükséges futótempót |
| **Arányt** | célidő + két tempó + sétahossz | a szükséges futáshosszt (gyakorlatban 15 mp-re felfelé kerekítve) |

Mindegyikhez: teljes ciklusok száma, hogy a cél futás vagy séta közben van-e, **Apple Watch ismétlésszám** (és +15%-os tartalék), arány-összehasonlító táblázat (1:1 … 9:1, folyamatos), célidő-táblázat a szükséges futótempóval, kilométerenkénti részidők.

### Haladó: felvezetés és séták kihagyása

- **Felvezetés a rajt után** (pl. tömegrajtnál): egy számsor, hány sétát futsz át egymás után. Alapérték: `3, 2, 1` → 11′ futás, séta, 8′ futás, séta, 5′ futás, séta (2:00/1:00-nál összesen 27′), utána a megszokott ritmus. Megadható külön, lassabb felvezető tempó is.
- **Menet közben kihagyott séták**: minden N-edik séta átfutása (pl. lejtőn, hátszélben). Az átfutott séta futótempóval számít.
- A kalkulátor kiírja a felvezetés idővonalát, mindkét opció hatását (nyereség vagy veszteség az opció nélkülihez képest), egy átfutott séta értékét (5:45/9:44-nél kb. +71 m, kb. 28 mp), egy kihagyási táblázatot, és az **Apple Watch-ra beállítandó lépéseket** (felvezetés lépései + Ismétlés N×).
- A szükséges futótempó és arány számítása ezeket az opciókat is figyelembe veszi.

### A modell

Opcionális felvezetés, majd ismétlődő ciklusok: `futás (runSec, runPace)` → `séta (walkSec, walkPace)`, futással kezdve, egyéb megállás nélkül; minden N-edik séta átfutható. A célba érés **pontosan szimulált**: a táv vége eshet futó- vagy sétaszakasz közepére is. Ezért az eredmény néhány másodperccel eltérhet az egyszerű „táv × átlagtempó” képlettől (félmaratonon jellemzően 10–20 mp-cel rövidebb, mert a cél futás közben van). A szükséges futótempót ugyanez a modell adja vissza (felezéses kereséssel), így a megjelenített célidő mindig egyezik a céllal.

## FIT elemzés

Bemenet: Strava → az Apple Watch-os futás → ⋯ → **Export Original** (iPhone-on Safari → aA → Asztali webhely kérése). Több fájl is betölthető egyszerre.

- Az Apple Watch egyéni edzése minden futó- és sétaszakaszt külön körként (lap) ír. A két leggyakoribb körhossz a futás és a séta; a gyorsabb a futás.
- Az ettől eltérő hosszú körök (bemelegítés, folyamatos rész a végén, maradék, szünet) külön listázva, és **nem** számítanak bele a futó- és sétatempóba.
- Kör nélküli fájlnál és kilométerenkénti köröknél a szakaszokat a simított sebességből becsli (és ezt jelzi). Ha nincs futás–séta váltakozás, folyamatos futásként értékeli.
- Eredmény: futó- és sétatempó, arány, ciklusszám, pulzus szakaszonként, a séták alatti pulzusesés, grafikon (szakaszok sebessége + pulzus).
- **Átvétel a kalkulátorba**: a futó- és sétahosszt, valamint a két tempót beírja a kalkulátorba.

## Projekt

```
src/fit/fit.ts          FIT olvasó (a swim-fit-merger projektből)
src/calc/calc.ts        kalkulátor: célidő, szükséges tempó/arány, táblázatok, részidők
src/analysis/runwalk.ts FIT futás–séta elemzés
src/ui/                 felület (magyar), grafikonok
public/                 manifest, service worker, ikonok (scripts/make_icons.py)
tests/unit/             Vitest: kalkulátor, elemzés szintetikus FIT fájlokon
tests/regression/       valódi futások – csak ha tests/fixtures/personal/ helyben létezik (nincs a repóban)
```

```
npm ci
npm run dev
npm test
npm run typecheck
npm run build
```

A `main` ágra feltöltés után a GitHub Actions lefuttatja a típusellenőrzést, a teszteket és a fordítást, majd kirakja az oldalt GitHub Pages-re. Saját FIT fájlok soha nem kerülnek a repóba (`*.fit` git-ignored).

## Telepítés

Az alkalmazás telepítés nélkül is használható a fenti címen, böngészőből. Telepítve saját ikonnal indul, és az első megnyitás után internet nélkül is működik. A fájlok sosem kerülnek fel sehova, minden a készüléken történik.

### iPhone / iPad

1. Nyisd meg a címet **Safariban** (iPhone-on csak Safariból lehet a kezdőképernyőre tenni).
2. Koppints a **Megosztás** gombra (négyzet felfelé mutató nyíllal).
3. Válaszd a **Főképernyőhöz adás** pontot, majd a **Hozzáadás** gombot.
4. Nyisd meg egyszer az ikonról internetkapcsolattal; utána offline is indul.

Használat: a **FIT elemzés** fülön a **Fájlok** appból választod ki a Strava-exportot (Strava weben → aktivitás → ⋯ → *Export Original*; iPhone-on Safari → aA → *Asztali webhely kérése*).

### Android

1. Nyisd meg a címet **Chrome-ban**.
2. Ha alul megjelenik az **Alkalmazás telepítése** sáv, koppints rá. Ha nem, a jobb felső **⋮** menüben válaszd az **Alkalmazás telepítése** pontot (régebbi Chrome-ban: **Hozzáadás a kezdőképernyőhöz**).
3. Erősítsd meg a **Telepítés** gombbal. Az app az alkalmazások közé és a kezdőképernyőre kerül.

Samsung Internet böngészőben: menü (☰) → **Oldal hozzáadása** → **Kezdőképernyő**.

Használat: a FIT fájlt a **Letöltések** mappából választhatod ki.

### Mac / Windows

- **Chrome vagy Edge:** a címsor jobb szélén megjelenő telepítés ikon (monitor lefelé mutató nyíllal), vagy menü → **Mentés és megosztás** / **Alkalmazások** → **Telepítés**.
- **Safari (macOS Sonoma vagy újabb):** **Fájl** menü → **Hozzáadás a Dockhoz**.

A telepített app saját ablakban indul, böngészősáv nélkül; a FIT fájlt a Letöltések mappából vagy fogd-és-vidd módszerrel adhatod meg.

### Frissítés

Új verzió a `main` ágra feltöltés után néhány perccel kikerül; a telepített app a következő, internettel történő megnyitáskor magától frissül.

A PWA működéséről részletesen: [swim-fit-merger/docs/PWA.md](https://github.com/rumpleristvan/swim-fit-merger/blob/main/docs/PWA.md).

A számok elméleti értékek állandó tempóval; versenyen frissítés, tömeg és a második félben jelentkező lassulás módosíthatja őket.

A kód felépítése, a modell és a FIT-elemzés részletesen: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (magyarul).
