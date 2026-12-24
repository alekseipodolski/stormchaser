# Simplifications

Where the calculation knowingly differs from the real atmosphere. The formulas are in `docs/SPEC.md`.

## Generated profile

`src/atmosphere/profile.ts`

- One analytic shape for every day. Only the moisture near the ground changes; the temperature at the ground is always 300 K and the tropopause is always at 12 km.
- The pressure at the ground is 1000 hPa. Central Kansas lies several hundred meters above sea level, so the real pressure there is lower.
- There is no sharp inversion above the moist layer, although it is common on real storm days. CIN comes only from the smooth profile.
- The profile ends at 15 km.

## Parcel ascent

`src/atmosphere/parcel.ts`

- The parcel starts at the ground with the temperature and moisture of the lowest level. The mean of the lowest layer and the most unstable level are not considered.
- The parcel does not mix with the air around it. Real updrafts take in dry air and are weaker than CAPE suggests.
- The parcel always has the pressure of its surroundings, and nothing pushes the air back down.
- Water falls out as soon as it condenses (pseudoadiabatic ascent): its weight does not slow the parcel, and its heat is lost to it.
- There is no ice. The heat released by freezing is missing, and saturation is always over liquid water.
- The heat of vaporization is the same at every temperature, and the heat capacity is that of dry air.
- LFC is the first and EL the last height with positive buoyancy above the cloud base. Stable layers between them are not subtracted from CAPE and are not counted in CIN.
- Without an LFC, CAPE and CIN are both 0, although such a day has a barrier. The absence shows in `lfc` and `el`, which are `null`.
- The search for the cloud base stops at 40% of the surface pressure, about 7 km up. Only air with almost no moisture gets there.
