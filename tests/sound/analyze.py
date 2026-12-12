"""The sound lab's measurements: for each WAV that run.mjs wrote, how loud,
how bright, how it starts and holds, how wide, how it answers velocity; which
presets are too alike; and a sheet of spectrograms.

    python3 tests/sound/analyze.py <dir> [sheet.png]
"""
import sys, glob, os, wave, json
import numpy as np

SEG = {  # (start, end) s, and the note (MIDI) it's about
    'low': (0.05, 0.85, 36), 'short': (1.05, 1.9, 51), 'chord': (2.05, 4.05, 65), 'mel': (4.65, 6.8, 76),
    'high': (7.25, 7.85, 84), 'soft': (8.35, 8.85, 60), 'hard': (9.05, 9.55, 60),
}
hz = lambda n: 440 * 2 ** ((n - 69) / 12)

def load(f):
    w = wave.open(f)
    sr, n = w.getframerate(), w.getnframes()
    x = np.frombuffer(w.readframes(n), dtype='<i2').astype(np.float64).reshape(-1, 2) / 32768
    return sr, x[:, 0], x[:, 1]

def aweight(f):
    f2 = f * f
    ra = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2) + 1e-30)
    return ra / 0.7943

def stft(x, sr, n=2048, hop=512):
    win = np.hanning(n)
    frames = [x[i:i + n] * win for i in range(0, len(x) - n, hop)]
    return np.abs(np.fft.rfft(np.array(frames), axis=1)), np.fft.rfftfreq(n, 1 / sr)

def mel_bands(freqs, nb=40, lo=40, hi=16000):
    m = lambda f: 2595 * np.log10(1 + f / 700)
    edges = 700 * (10 ** (np.linspace(m(lo), m(hi), nb + 2) / 2595) - 1)
    W = np.zeros((nb, len(freqs)))
    for b in range(nb):
        a, c, e = edges[b], edges[b + 1], edges[b + 2]
        W[b] = np.clip(np.minimum((freqs - a) / (c - a), (e - freqs) / (e - c)), 0, None)
    return W

def measure(f):
    sr, L, R = load(f)
    M = (L + R) / 2
    S, freqs = stft(M, sr)
    aw = aweight(freqs)
    hop = 512 / sr
    t = np.arange(len(S)) * hop + 1024 / sr
    out = {}
    for k, (a, b, n) in SEG.items():
        sel = (t >= a) & (t < b)
        P = (S[sel] ** 2)
        tot = P.sum(axis=1) + 1e-20
        cen = (P * freqs).sum(axis=1) / tot
        loud = 10 * np.log10(((P * aw ** 2).sum(axis=1).mean()) / (2048 * 0.375) ** 2 * 2 + 1e-20)
        out[k] = {'loud': loud, 'cen': float(np.median(cen)), 'bright': float(np.median(cen) / hz(n))}
    # how loud it feels played: the loud end (90th percentile) of every frame's loudness, over the whole phrase
    fl = 10 * np.log10((S ** 2 * aw ** 2).sum(axis=1) / (2048 * 0.375) ** 2 * 2 + 1e-20)
    play = float(np.percentile(fl[fl > fl.max() - 40], 90))
    # the chord: how it starts and holds
    i0, i1 = int(2.05 * sr), int(4.05 * sr)
    env = np.sqrt(np.convolve(M[i0:i1] ** 2, np.ones(480) / 480, mode='same'))
    pk = env.max() + 1e-12
    att = np.argmax(env >= 0.9 * pk) / sr
    hold = env[-int(0.3 * sr):].mean() / pk
    # after the chord's let-go: the release (how long to −30 dB)
    r0 = int(4.05 * sr)
    renv = np.sqrt(np.convolve(M[r0:r0 + int(0.6 * sr)] ** 2, np.ones(480) / 480, mode='same'))
    rel = np.argmax(renv < pk * 10 ** (-30 / 20)) / sr if (renv < pk * 10 ** (-30 / 20)).any() else 0.6
    # width: the side's share in the chord
    Sd, Md = (L - R)[i0:i1] / 2, M[i0:i1]
    width = float(np.sqrt((Sd ** 2).mean() / ((Md ** 2).mean() + 1e-20)))
    # a timbre fingerprint: the chord's average mel spectrum (dB, its own level taken off) + its envelope shape
    W = mel_bands(freqs)
    sel = (t >= 2.1) & (t < 4.0)
    mel = 10 * np.log10(W @ (S[sel] ** 2).mean(axis=0) + 1e-12)
    mel -= mel.max()
    mel = np.maximum(mel, -60)
    shape = np.interp(np.linspace(0, len(env) - 1, 16), np.arange(len(env)), env / pk)
    fp = np.concatenate([mel / 60, shape * 1.5])
    return {'seg': out, 'play': play, 'att': att, 'hold': float(hold), 'rel': float(rel), 'width': width, 'fp': fp,
            'vel_db': out['hard']['loud'] - out['soft']['loud'], 'vel_bright': out['hard']['cen'] / max(1, out['soft']['cen']),
            'peak': float(np.abs(np.stack([L, R])).max()), 'S': S, 'freqs': freqs, 't': t}

def main():
    d = sys.argv[1]
    files = sorted(glob.glob(os.path.join(d, '*.wav')), key=os.path.getmtime)
    res = {os.path.basename(f)[:-4]: measure(f) for f in files}
    print(f"{'preset':12} {'play':>5} {'loud':>5} {'lowL':>5} {'hiL':>5} {'bright':>6} {'lowBr':>6} {'hiBr':>6} {'att':>5} {'hold':>5} {'rel':>5} {'width':>5} {'velDb':>5} {'velBr':>5}")
    for k, r in res.items():
        s = r['seg']
        print(f"{k:12} {r['play']:5.1f} {s['chord']['loud']:5.1f} {s['low']['loud']:5.1f} {s['high']['loud']:5.1f} {s['chord']['bright']:6.1f} {s['low']['bright']:6.1f} {s['high']['bright']:6.1f} {r['att']:5.2f} {r['hold']:5.2f} {r['rel']:5.2f} {r['width']:5.2f} {r['vel_db']:5.1f} {r['vel_bright']:5.2f}")
    names = list(res)
    F = np.array([res[k]['fp'] for k in names])
    D = np.sqrt(((F[:, None] - F[None]) ** 2).sum(-1))
    pairs = sorted((D[i, j], names[i], names[j]) for i in range(len(names)) for j in range(i + 1, len(names)))
    print('\nmost alike (distance; smaller = more alike):')
    for dd, a, b in pairs[:12]: print(f'  {dd:5.2f}  {a} ~ {b}')
    near = {k: min(D[i, j] for j in range(len(names)) if j != i) for i, k in enumerate(names)}
    print('\nnearest neighbour per preset:', ', '.join(f'{k} {v:.2f}' for k, v in near.items()))
    if len(sys.argv) > 2:
        import matplotlib; matplotlib.use('Agg')
        import matplotlib.pyplot as plt
        n = len(names); cols = 5; rows = (n + cols - 1) // cols
        fig, axs = plt.subplots(rows, cols, figsize=(cols * 4, rows * 2.4))
        for ax, k in zip(axs.flat, names):
            r = res[k]
            Sg = 20 * np.log10(r['S'].T + 1e-9)
            ax.pcolormesh(r['t'], r['freqs'], Sg, vmin=Sg.max() - 80, vmax=Sg.max(), cmap='magma', shading='auto')
            ax.set_yscale('symlog', linthresh=200); ax.set_ylim(30, 20000); ax.set_title(k, fontsize=10); ax.set_xticks([]); ax.set_yticks([])
        for ax in axs.flat[n:]: ax.axis('off')
        plt.tight_layout(); plt.savefig(sys.argv[2], dpi=70)
main()
