"""Precipitation experiment: which particles produce the forward flank. Run: python precip_reference.py
Writes precip_reference.png. The hook and the precipitation-free zone do NOT form here: they must be added separately."""
import numpy as np
from met_reference import weisman_klemp, hodograph, bunkers_right, PRESETS

def run(preset, vmeso, rm=2500.0, n=60000, seed=7, zmelt=4000.0, zend=1000.0, dt=5.0):
    rng = np.random.default_rng(seed)
    z0, _, p0, _ = weisman_klemp(0.014); u0, v0 = hodograph(z0, **preset); cu, cv = bunkers_right(z0, p0, u0, v0)
    r = 1500 + 3500 * np.sqrt(rng.random(n)); a = rng.random(n) * 2 * np.pi
    x, y, z = r * np.cos(a), r * np.sin(a), rng.uniform(4500, 11000, n)
    hail = rng.random(n) < 0.04
    D = np.where(hail, rng.uniform(8, 45, n), np.clip(rng.gamma(2.0, 0.9, n), 0.5, 6))   # mm
    vrain, vice, vhail = 9.65 - 10.3 * np.exp(-0.6 * D), 1.0 + 1.1 * D, 4.5 * np.sqrt(D)  # m/s
    act = np.arange(n)
    for _ in range(1600):
        if not len(act): break
        X, Y, Z = x[act], y[act], z[act]; u, v = hodograph(Z, **preset); q = np.hypot(X, Y) + 1
        top = np.where(Z < 7000, 1, np.maximum(0, 1 - (Z - 7000) / 3000))
        vt = vmeso * 1.398 * (rm / q) * (1 - np.exp(-1.2564 * (q / rm) ** 2)) * top
        ex = 18 * np.exp(-((Z - 10000) / 1800) ** 2) * np.minimum(q / 4000, 4000 / q)      # outflow at the top
        w = 40 * np.exp(-(q / 2200) ** 2) * np.sin(np.pi * np.clip(Z / 12000, 0, 1))
        f = np.clip((Z - zmelt) / 800, 0, 1)
        vf = np.where(hail[act], vhail[act], vrain[act] * (1 - f) + vice[act] * f) * np.exp(Z * 0.4 / 9500)
        x[act] = X + (u - cu - vt * Y / q + ex * X / q) * dt; y[act] = Y + (v - cv + vt * X / q + ex * Y / q) * dt
        z[act] = np.minimum(Z + (w - vf) * dt, 12000); act = act[z[act] > zend]
    wt = np.minimum(D, 20) ** 6 / np.maximum(np.where(hail, vhail, vrain), 1)
    H, _, _ = np.histogram2d(x, y, bins=140, range=[[-20e3, 50e3], [-25e3, 45e3]], weights=wt)
    k = np.exp(-0.5 * (np.arange(-4, 5) / 1.3) ** 2); k /= k.sum()
    for ax in (0, 1): H = np.apply_along_axis(lambda m: np.convolve(m, k, 'same'), ax, H)
    return 10 * np.log10(H / H.max() + 1e-9) + 62

if __name__ == "__main__":
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    f, ax = plt.subplots(1, 3, figsize=(15, 5.3))
    for A, (n, v) in zip(ax, (("strong", 0), ("strong", 28), ("weak", 10))):
        d = run(PRESETS[n], v); A.imshow(np.where(d > 10, d, np.nan).T, origin="lower", extent=[-20, 50, -25, 45], cmap="turbo", vmin=10, vmax=65)
        A.plot(0, 0, "k+", ms=14); A.set(title=f"{n}, mesocyclone {v} m/s", xlabel="east, km", ylabel="north, km")
    plt.tight_layout(); plt.savefig("precip_reference.png", dpi=70)
