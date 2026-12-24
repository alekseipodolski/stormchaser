"""Reference atmosphere calculation for the game. Run: python met_reference.py
Writes golden.json. Check and source of the CAPE/CIN/LCL/SRH/Bunkers numbers: MetPy.
SI units: m, s, K, Pa, kg/kg. Wind axes: u is east, v is north. Height above ground."""
import json, math
import numpy as np

G, RD, RV, CP, LV = 9.81, 287.04, 461.5, 1005.0, 2.5e6
EPS, P0, A = RD / RV, 1.0e5, 1.2564312086261696  # A: Burgers-Rott vortex maximum at r = rm


def e_sat(T):                      # Bolton (1980), Pa
    return 611.2 * np.exp(17.67 * (T - 273.15) / (T - 29.65))


def q_sat(T, p):                   # saturation mixing ratio
    e = e_sat(T)
    return EPS * e / (p - e)


def t_virtual(T, q):
    return T * (1 + q / EPS) / (1 + q)


def weisman_klemp(qv0, dz=50.0, ztop=15000.0, th0=300.0, thtr=343.0, ttr=213.0, ztr=12000.0):
    z = np.arange(0, ztop + dz / 2, dz)
    s = np.minimum(z / ztr, 1) ** 1.25
    th = np.where(z <= ztr, th0 + (thtr - th0) * s, thtr * np.exp(G * (z - ztr) / (CP * ttr)))
    rh = np.where(z <= ztr, 1 - 0.75 * s, 0.25)
    pi, qv = np.ones_like(z), np.zeros_like(z)
    for i in range(len(z)):
        for _ in range(3 if i else 1):   # moisture and pressure are coupled, three iterations are enough
            if i:
                a = t_virtual(th[i - 1], qv[i - 1])
                b = t_virtual(th[i], qv[i] if qv[i] else qv[i - 1])
                pi[i] = pi[i - 1] - G * dz / (CP * 0.5 * (a + b))
            p = P0 * pi[i] ** (CP / RD)
            qv[i] = min(qv0, rh[i] * q_sat(th[i] * pi[i], p))
    return z, th * pi, P0 * pi ** (CP / RD), qv


def lcl(T, p, q):                  # exact base: dry ascent to saturation, bisection on p
    lo, hi = p * 0.4, p
    for _ in range(60):
        m = 0.5 * (lo + hi)
        if q_sat(T * (m / p) ** (RD / CP), m) > q: hi = m
        else: lo = m
    return hi, T * (hi / p) ** (RD / CP)


def moist(T, p1, p2):              # pseudoadiabat, RK4
    def f(t, p):
        q = q_sat(t, p)
        return (RD * t + LV * q) / (p * (CP + LV * LV * q * EPS / (RD * t * t)))
    n = max(1, int(abs(p1 - p2) / 200)); h = (p2 - p1) / n; p = p1
    for _ in range(n):
        k1 = f(T, p); k2 = f(T + h * k1 / 2, p + h / 2); k3 = f(T + h * k2 / 2, p + h / 2); k4 = f(T + h * k3, p + h)
        T += h * (k1 + 2 * k2 + 2 * k3 + k4) / 6; p += h
    return T


def parcel(z, T, p, qv):           # parcel from the ground
    pl, tl = lcl(T[0], p[0], qv[0])
    zl = float(np.interp(-np.log(pl), -np.log(p), z))
    Tp, qp, t, pp = np.empty_like(T), np.empty_like(T), tl, pl
    for i in range(len(z)):
        if p[i] >= pl: Tp[i], qp[i] = T[0] * (p[i] / p[0]) ** (RD / CP), qv[0]
        else:
            t = moist(t, pp, p[i]); pp = p[i]; Tp[i], qp[i] = t, q_sat(t, p[i])
    B = G * (t_virtual(Tp, qp) / t_virtual(T, qv) - 1)
    zf = np.arange(0, z[-1], 5.0); b = np.interp(zf, z, B)
    ok = np.where((b > 0) & (zf >= zl))[0]
    if not len(ok): return dict(cape=0.0, cin=0.0, lcl=zl, lfc=None, el=None)
    lfc, el = zf[ok[0]], zf[ok[-1]]
    return dict(cape=float(np.maximum(b[(zf >= lfc) & (zf <= el)], 0).sum() * 5),
                cin=float(np.minimum(b[zf < lfc], 0).sum() * 5), lcl=zl, lfc=float(lfc), el=float(el))


def hodograph(z, sfc, L, S):       # quarter circle 0-2 km, straight line above, constant from 8 km
    a = np.clip(z / 2000, 0, 1) * math.pi / 2
    k = np.clip((z - 2000) / 4000, 0, 1.5)
    return sfc[0] + L * (1 - np.cos(a)) + S * k, sfc[1] + L * np.sin(a)


def layer_mean(z, p, f, lo, hi):   # pressure-weighted mean
    k = (z >= lo) & (z <= hi)
    return float(np.trapezoid(f[k] * p[k], z[k]) / np.trapezoid(p[k], z[k]))


def bunkers_right(z, p, u, v):     # Bunkers et al. (2000), right-moving storm
    um, vm = (layer_mean(z, p, f, 0, 6000) for f in (u, v))
    sx, sy = (layer_mean(z, p, f, 5500, 6000) - layer_mean(z, p, f, 0, 500) for f in (u, v))
    s = math.hypot(sx, sy)
    return um + 7.5 * sy / s, vm - 7.5 * sx / s


def srh(z, u, v, cu, cv, top):
    k = z <= top; a, b = u[k] - cu, v[k] - cv
    return float(np.sum(a[1:] * b[:-1] - a[:-1] * b[1:]))


def stp_fixed(cape, cin, zlcl, srh1, shear6):   # SPC, fixed layer variant
    l = min(1, max(0, (2000 - zlcl) / 1000)); s = 0 if shear6 < 12.5 else min(shear6, 30) / 20
    c = min(1, max(0, (200 + cin) / 150))
    return max(0.0, cape / 1500 * l * srh1 / 150 * s * c)


# Burgers-Rott vortex. x = r / rm, V as a fraction of vm, F as a fraction of rho*vm^2
def vortex_v(x): return (1 + 1 / (2 * A)) * (1 - math.exp(-A * x * x)) / x if x > 1e-6 else 0.0


_x = np.linspace(1e-4, 200, 2_000_000); _g = ((1 + 1 / (2 * A)) * (1 - np.exp(-A * _x ** 2)) / _x) ** 2 / _x
_c = np.concatenate([[0], np.cumsum((_g[1:] + _g[:-1]) / 2 * np.diff(_x))])
def deficit(x): return float(_c[-1] - np.interp(x, _x, _c))


def funnel_radius(z, zb, vm, rm):  # visible funnel radius at height z, 0 if there is none there
    need = G * (zb - z) / vm ** 2
    if need >= deficit(1e-4): return 0.0
    return rm * float(np.interp(-need, -(_c[-1] - _c), _x))


PRESETS = dict(weak=dict(sfc=(-1, 4), L=4, S=8), moderate=dict(sfc=(-2, 6), L=8, S=14),
               strong=dict(sfc=(-3, 8), L=12, S=18), extreme=dict(sfc=(-4, 8), L=15, S=17))

if __name__ == "__main__":
    import warnings; warnings.filterwarnings("ignore")
    import metpy, metpy.calc as mc
    from metpy.units import units as U
    out = dict(metpy=metpy.__version__, thermo=[], wind=[], vortex=[], funnel=[])
    soundings = {}
    for q in (0.012, 0.013, 0.014, 0.015, 0.016):
        z, T, p, qv = weisman_klemp(q); soundings[q] = (z, T, p, qv); m = parcel(z, T, p, qv)
        P, K = p / 100 * U.hPa, T * U.K
        Td = mc.dewpoint(p * qv / (EPS + qv) * U.Pa)
        c, i = mc.cape_cin(P, K, Td, mc.parcel_profile(P, K[0], Td[0]))
        pl, _ = mc.lcl(P[0], K[0], Td[0])
        zl = float(np.interp(-np.log(pl.to('Pa').m), -np.log(p), z))
        out['thermo'].append(dict(qv0=q, ours=m, metpy=dict(cape=float(c.m), cin=float(i.m), lcl=zl)))
        print(q, {k: round(v) for k, v in m.items()}, '| MetPy', round(float(c.m)), round(float(i.m)), round(zl))
    z, T, p, qv = soundings[0.014]; h = z * U.m; P = p / 100 * U.hPa
    for n, kw in PRESETS.items():
        u, v = hodograph(z, **kw); cu, cv = bunkers_right(z, p, u, v)
        s1, s3 = srh(z, u, v, cu, cv, 1000), srh(z, u, v, cu, cv, 3000)
        i6 = np.argmin(abs(z - 6000)); sh = math.hypot(u[i6] - u[0], v[i6] - v[0])
        ms = [float(mc.storm_relative_helicity(h, u * U('m/s'), v * U('m/s'), d * U.m, storm_u=cu * U('m/s'), storm_v=cv * U('m/s'))[2].m) for d in (1000, 3000)]
        rm = mc.bunkers_storm_motion(P, u * U('m/s'), v * U('m/s'), h)[0].m
        spd, hd = math.hypot(cu, cv), math.degrees(math.atan2(cu, cv)) % 360
        st = {str(q): stp_fixed(m['ours']['cape'], m['ours']['cin'], m['ours']['lcl'], s1, sh) for q, m in ((t['qv0'], t) for t in out['thermo'])}
        rec = dict(name=n, params=dict(kw, sfc=list(kw['sfc'])), shear6=sh, srh1=s1, srh3=s3, motion=[cu, cv], speed=spd, heading=hd, gridSpeed=abs(cu) + abs(cv), stp=st, metpy=dict(srh1=ms[0], srh3=ms[1], motion=[float(rm[0]), float(rm[1])]))
        out['wind'].append(rec)
        print(n, 'shr %.1f srh %.0f/%.0f (MetPy %.0f/%.0f) c=(%.2f,%.2f) MetPy (%.2f,%.2f) %.0f km/h hdg %.0f road %.0f STP14 %.2f STP16 %.2f' % (sh, s1, s3, *ms, cu, cv, *rm, spd * 3.6, hd, rec['gridSpeed'] * 3.6, st['0.014'], st['0.016']))
    for x in (0.25, 0.5, 1, 2, 4): out['vortex'].append(dict(x=x, v=vortex_v(x), deficit=deficit(x)))
    out['centralDeficit'] = deficit(1e-4)
    for zb in (400, 600, 800, 1000): out['funnel'].append(dict(base=zb, vTouch=math.sqrt(G * zb / deficit(1e-4))))
    out['funnelShape'] = [dict(base=600, vm=70, rm=100, z=zz, r=funnel_radius(zz, 600, 70, 100)) for zz in (0, 100, 200, 300, 400, 500, 550)]
    print('deficit', out['centralDeficit'], [round(f['vTouch'], 1) for f in out['funnel']], [round(f['r']) for f in out['funnelShape']], out['vortex'])
    json.dump(out, open('golden.json', 'w'), ensure_ascii=False, indent=1)
