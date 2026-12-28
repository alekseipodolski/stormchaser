# Sources of data

Data in this repository that was not made for the project. Models are listed in `docs/ASSETS.md`.

## Soundings

- **What:** 20 weather balloon soundings from 2003 to 2019, `tests/soundings/*.csv`, unchanged as downloaded on 2026-12-24.
- **Source:** [Iowa Environmental Mesonet of Iowa State University](https://mesonet.agron.iastate.edu/archive/raob). The archive collects them from NOAA (SPC and the IGRA archive of NCEI).
- **Terms:** ["The materials found on this website are in the public domain and may be used freely by anyone for any lawful purpose."](https://mesonet.agron.iastate.edu/disclaimer.php) The site asks to be mentioned as the source.
- **Decision:** `CLAUDE.md` keeps raw geodata out of git. On 2026-12-24 the project author allowed these 20 files (about 150 KB) for the tests. The rule stays for everything else.
- **Download again:** `sh tools/soundings/download.sh`. The list with the checksums is `tools/soundings/SHA256SUMS`.

## Position of the sun

- **What:** 12 positions of the sun and the times of sunrise, noon and sunset on 5 days, in `tests/sun.test.ts`, taken on 2026-12-24.
- **Source:** the [data services of the U.S. Naval Observatory](https://aa.usno.navy.mil/data/api), a work of the US government.

## Stars, moon and planets

Text for the game:

> Star positions, brightness and colours: Wikidata (CC0 1.0).
>
> Moon, planets and Sun: fitted by us to NASA/JPL Solar System Dynamics, Horizons, https://ssd.jpl.nasa.gov, retrieved 2026-12-28.

- **Stars, what:** names, numbers in Wikidata, places, magnitudes and colors of 240 stars, `src/atmosphere/star-table.ts`, queried on 2026-12-28.
- **Source:** [Wikidata](https://www.wikidata.org/). **Terms:** ["All structured data (i.e. the main, Property, Lexeme, and EntitySchema namespaces) is released into the public domain under Creative Commons Zero"](https://www.wikidata.org/wiki/Wikidata:Licensing). The author agreed to this source on 2026-12-28.
- **Changed by us:** the magnitude of Dschubba is our own estimate. Mizar, Albireo and Cor Caroli are the sum of two stars. Mintaka and Meissa are left out.
- **Checked against** Hipparcos and the Bright Star Catalogue, read through [HEASARC](https://heasarc.gsfc.nasa.gov/). Nothing of them is in the table. The Bright Star Catalogue was not used as the source, because its terms name scientific research only.
- **Query again** at https://query.wikidata.org/sparql. To find the stars, then their values, with the numbers of the table for `ids`:

  ```
  SELECT ?s ?v WHERE { ?m ps:P1215 ?v . hint:Prior hint:rangeSafe true . FILTER(?v < 3.76 && ?v > -2) ?m pq:P1227 wd:Q4892529 . ?s p:P1215 ?m }

  SELECT ?s ?sLabel ?ra ?dec ?v ?vr ?b ?br WHERE { VALUES ?s { ids } ?s wdt:P6257 ?ra ; wdt:P6258 ?dec ; p:P1215 ?m , ?n .
    ?m ps:P1215 ?v ; pq:P1227 wd:Q4892529 ; wikibase:rank ?vr . ?n ps:P1215 ?b ; pq:P1227 wd:Q6746395 ; wikibase:rank ?br .
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,de,fr" } }
  ```

- **Planets, and reference values for the moon:** lines through places of [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/) in `src/atmosphere/planets.ts`, and values in `tests/night-sky.test.ts`, taken on 2026-12-28. **Terms:** ["No permissions are needed. The data provided on this site are considered public domain."](https://ssd.jpl.nasa.gov/faq.html) JPL asks for a link and a note where data were changed; nothing may look as if NASA, Caltech or JPL recommended the game. The moon itself is calculated with the formulas of Meeus.
- **Reference values for the stars:** the [data services of the U.S. Naval Observatory](https://aa.usno.navy.mil/data/celnav), a work of the US government.
