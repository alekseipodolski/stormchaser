"""Reference values for the 20 real soundings in tests/soundings, from MetPy. Writes reference/soundings.json.

Environment, Python 3.12, with uv or venv; run from the root of the repository:
  uv venv --python 3.12 .venv && uv pip install --python .venv metpy==1.7.1 numpy==2.5.5
  python3.12 -m venv .venv && .venv/bin/pip install metpy==1.7.1 numpy==2.5.5
  .venv/bin/python -I reference/sounding_reference.py

The files are read here a second time, without the TypeScript reader. MetPy gets its usual input: the levels with
temperature and dew point for CAPE, CIN and LCL, the levels with wind for motion, shear and SRH. Nothing is interpolated
between the two kinds of rows, so a mistake in the merged levels of src/atmosphere/raob.ts shows up as a difference.
The calls are those of met_reference.py. SI units, wind axes: u is east, v is north."""
import csv, json, math, sys, warnings
from pathlib import Path

import numpy as np
import metpy, metpy.calc as mc, metpy.constants
from metpy.units import units as U

HERE = Path(__file__).resolve().parent
sys.path.append(str(HERE))         # python -I leaves this folder out
import met_reference as met

MS, M = U('m/s'), U.m
warnings.filterwarnings("ignore")


def read(path):
    """Station elevation, levels with temperature and dew point (hPa, m, °C, °C), levels with wind (hPa, m, kt, °)."""
    with open(path) as f:
        rows = list(csv.DictReader(f))
    ground = next(r for r in rows if r['levelcode'] == '9')
    p0, z0 = float(ground['pressure_mb']), float(ground['height_m'])

    def levels(*names):
        found = {}                 # by pressure: the first row of two with the same pressure stays
        for r in rows:
            values = [r[n] for n in ('pressure_mb', 'height_m', *names)]
            if 'M' in values: continue
            p, z, *_ = values = [float(v) for v in values]
            if r is ground or (p < p0 and z > z0): found.setdefault(p, values)
        return np.array([found[p] for p in sorted(found, reverse=True)]).T

    return z0, levels('tmpc', 'dwpc'), levels('speed_kts', 'drct')


def cape_from_lcl(P, T, Td, parcel, pl):
    """Positive area of the same parcel curve from the LCL up, J/kg. Not the value of the criterion: it shows what cape_cin
    leaves out. That starts at the first level above the LFC when the LFC is not a crossing of the curves, and at the first
    crossing above the LCL when the parcel already rises at the LCL."""
    q = np.where(P > pl, mc.saturation_mixing_ratio(P[0], Td[0]).m, mc.saturation_mixing_ratio(P, parcel).m)
    excess = (mc.virtual_temperature(parcel, q * U('')) - mc.virtual_temperature_from_dewpoint(P, T, Td)).m_as('delta_degC')
    x = -np.log(P.m_as('hPa'))
    fine = np.linspace(-np.log(pl.m_as('hPa')), x[-1], 100_001)
    return float(metpy.constants.Rd.m_as('J/(kg K)') * np.trapezoid(np.maximum(np.interp(fine, x, excess), 0), fine))


def our_motion(p, u, v, z):
    """Motion after SPEC section 4: met_reference.py needs levels at the bounds of the layers, so they are added."""
    zz = np.union1d(z, [500.0, 5500.0, 6000.0])
    return met.bunkers_right(zz, *(np.interp(zz, z, f) for f in (p, u, v)))


def reference(path):
    z0, (p, z, t, td), (pw, zw, speed, direction) = read(path)
    P, T, Td = p * U.hPa, (t + 273.15) * U.K, (td + 273.15) * U.K
    parcel = mc.parcel_profile(P, T[0], Td[0])
    cape, cin = mc.cape_cin(P, T, Td, parcel)
    pl, _ = mc.lcl(P[0], T[0], Td[0])
    lcl = float(np.interp(-np.log(pl.to('hPa').m), -np.log(p), z - z0))

    u, v = (c.to('m/s') for c in mc.wind_components(speed * U.knots, direction * U.deg))
    h, PW = (zw - z0) * M, pw * U.hPa
    own = mc.bunkers_storm_motion(PW, u, v, h)[0].to('m/s').m
    ours = our_motion(pw, u.m, v.m, h.m)

    def srh(depth, motion):
        cu, cv = motion
        return float(mc.storm_relative_helicity(h, u, v, depth * M, storm_u=cu * MS, storm_v=cv * MS)[2].m)

    shear6 = float(np.hypot(*(c.to('m/s').m for c in mc.bulk_shear(PW, u, v, height=h, depth=6000 * M))))
    cape, cin = float(cape.m), float(cin.m)
    srh1, srh3 = srh(1000, ours), srh(3000, ours)
    return dict(name=path.stem, motion=[float(c) for c in ours],
                metpy=dict(cape=cape, capeFromLcl=cape_from_lcl(P, T, Td, parcel, pl), cin=cin, lcl=lcl, shear6=shear6, motion=[float(c) for c in own], srh1=srh1, srh3=srh3,
                           srh1OwnMotion=srh(1000, own), srh3OwnMotion=srh(3000, own)),
                stp=met.stp_fixed(cape, cin, lcl, srh1, shear6))


if __name__ == "__main__":
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / 'tests' / 'soundings'
    out = dict(metpy=metpy.__version__, soundings=[reference(f) for f in sorted(folder.glob('*.csv'))])
    (HERE / 'soundings.json').write_text(json.dumps(out, indent=1, allow_nan=False) + '\n')
    for s in out['soundings']:
        print(s['name'], {k: np.round(x, 1).tolist() for k, x in s['metpy'].items()}, 'STP %.2f' % s['stp'])
