# Sources of data

Data in this repository that was not made for the project. Models are listed in `docs/ASSETS.md`.

## Soundings

- **What:** 20 weather balloon soundings from 2003 to 2019, `tests/soundings/*.csv`, unchanged as downloaded on 2026-12-24.
- **Source:** [Iowa Environmental Mesonet of Iowa State University](https://mesonet.agron.iastate.edu/archive/raob). The archive collects them from NOAA (SPC and the IGRA archive of NCEI).
- **Terms:** ["The materials found on this website are in the public domain and may be used freely by anyone for any lawful purpose."](https://mesonet.agron.iastate.edu/disclaimer.php) The site asks to be mentioned as the source.
- **Decision:** `CLAUDE.md` keeps raw geodata out of git. On 2026-12-24 Aleksei allowed these 20 files (about 150 KB) for the tests. The rule stays for everything else.
- **Download again:** `sh tools/soundings/download.sh`. The list with the checksums is `tools/soundings/SHA256SUMS`.
