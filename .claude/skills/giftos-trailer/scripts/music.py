"""Score a trailer to its timeline. Synthesised from scratch, so there are no rights issues.

python3 music.py <timeline.json> <preset: cinematic|piano|pulse> <out.wav>

timeline.json comes from render.cjs: {"duration": s, "cues": [scene start times], "scenes": [...]}.
Every cue gets a hit, the last cue (the end card) gets a riser, a short silence and a low boom.
"""
import json, sys, wave
import numpy as np

tl = json.load(open(sys.argv[1])); PRESET = sys.argv[2] if len(sys.argv) > 2 else 'cinematic'; OUT = sys.argv[3] if len(sys.argv) > 3 else 'music.wav'
SR = 44100; DUR = float(tl['duration']); CUES = [float(c) for c in tl['cues']]; END = CUES[-1]
N = int(SR * DUR); t = np.arange(N) / SR; out = np.zeros((N, 2))
rng = np.random.default_rng(7)

def hz(m): return 440 * 2 ** ((m - 69) / 12)
def lowpass(x, cut):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR); X *= 1 / np.sqrt(1 + (f / cut) ** 4); return np.fft.irfft(X, len(x))
def env(n, a, r):
    e = np.ones(n); A = max(1, min(int(a * SR), n // 2)); R = max(1, min(int(r * SR), n // 2))
    e[:A] = np.linspace(0, 1, A); e[-R:] *= np.linspace(1, 0, R); return e
def add(s, sig, pan=0.5):
    s = int(s * SR); e = min(N, s + len(sig))
    if e <= s or s < 0: return
    out[s:e, 0] += sig[:e - s] * (1 - pan) * 2 * 0.5 + sig[:e - s] * 0.5 * (1 - abs(pan - .5))
    out[s:e, 1] += sig[:e - s] * pan * 2 * 0.5 + sig[:e - s] * 0.5 * (1 - abs(pan - .5))

if PRESET == 'piano':
    BPM, chords, bass = 76, [[48, 55, 60, 64], [43, 50, 55, 59], [45, 52, 57, 60], [41, 48, 53, 57]], [36, 31, 33, 29]   # C G Am F
elif PRESET == 'pulse':
    BPM, chords, bass = 104, [[45, 52, 57, 60], [41, 48, 53, 57], [48, 55, 60, 64], [43, 50, 55, 59]], [33, 29, 36, 31]  # Am F C G
else:
    BPM, chords, bass = 70, [[45, 52, 57, 60], [41, 48, 53, 60], [48, 55, 60, 64], [43, 50, 55, 62]], [33, 29, 36, 31]   # Am F C G(sus)
beat = 60 / BPM; CH = 2 * 4 * beat

# --- harmonic bed (pad / strings) ---
k = 0; pos = 0.0
while pos < DUR:
    n = int(min(CH + 1.2, DUR - pos + 0.01) * SR)
    if n <= 0: break
    tt = np.arange(n) / SR; ch = chords[k % 4]
    if PRESET == 'piano':
        pad = sum(np.sin(2 * np.pi * hz(m) * tt * d) * w for m in ch for d, w in ((1, .5), (1.003, .25))) * 0.03
    else:  # detuned saw-ish strings, low-passed
        sig = np.zeros(n)
        for m in ch + [ch[0] + 12]:
            for d in (0.996, 1.0, 1.004):
                ph = (hz(m) * d * tt) % 1.0; sig += (2 * ph - 1) * 0.5
        pad = lowpass(sig, 900 if PRESET == 'cinematic' else 1400) * (0.016 if PRESET == 'cinematic' else 0.011)
    pad *= env(n, 1.4 if PRESET != 'pulse' else .4, 1.2)
    b = np.sin(2 * np.pi * hz(bass[k % 4]) * tt) * env(n, .08, .9) * (0.16 if PRESET != 'piano' else 0.1)
    add(pos, pad + b, .5); k += 1; pos += CH

# --- motif ---
if PRESET == 'piano':
    step = beat / 2; i = 0; pos = 1.0
    while pos < END - 0.6:
        ch = chords[int(pos // CH) % 4]; m = ch[[0, 2, 1, 3, 2, 1][i % 6]] + 12
        n = int(2.2 * SR); tt = np.arange(n) / SR; f = hz(m)
        note = (np.sin(2 * np.pi * f * tt) + .45 * np.sin(2 * np.pi * 2 * f * tt) * np.exp(-tt * 3) + .2 * np.sin(2 * np.pi * 3 * f * tt) * np.exp(-tt * 5)) * np.exp(-tt * 2.4) * 0.06
        note[:150] *= np.linspace(0, 1, 150); add(pos, note, .35 + .3 * (i % 2)); i += 1; pos += step
elif PRESET == 'pulse':
    step = beat / 2; i = 0; pos = CUES[1] if len(CUES) > 1 else 2.0
    while pos < END - 0.6:
        ch = chords[int(pos // CH) % 4]; m = ch[i % 4] + 12
        n = int(step * SR * .9); tt = np.arange(n) / SR; ph = (hz(m) * tt) % 1
        note = lowpass((ph < .5).astype(float) - .5, 2200) * np.exp(-tt * 9) * 0.07; add(pos, note, .3 + .4 * (i % 2)); i += 1; pos += step
    pos = CUES[1] if len(CUES) > 1 else 2.0; bi = 0
    while pos < END - 0.6:
        n = int(.3 * SR); tt = np.arange(n) / SR
        add(pos, np.sin(2 * np.pi * (48 + 95 * np.exp(-tt * 32)) * tt) * np.exp(-tt * 11) * 0.22)
        hn = int(.05 * SR); hat = rng.standard_normal(hn) * np.exp(-np.arange(hn) / SR * 90) * 0.03
        add(pos + beat / 2, hat - lowpass(hat, 6500), .6); bi += 1; pos += beat
else:  # cinematic: slow bell motif an octave up + low ostinato
    step = beat; i = 0; pos = 1.2
    while pos < END - 0.6:
        ch = chords[int(pos // CH) % 4]; m = ch[[0, 1, 2, 1][i % 4]] + 24
        n = int(2.6 * SR); tt = np.arange(n) / SR; f = hz(m)
        note = (np.sin(2 * np.pi * f * tt) + .3 * np.sin(2 * np.pi * 2.76 * f * tt) * np.exp(-tt * 5)) * np.exp(-tt * 1.8) * 0.035
        note[:200] *= np.linspace(0, 1, 200); add(pos, note, .3 + .4 * (i % 2)); i += 1; pos += step * 2
    pos = CUES[1] if len(CUES) > 1 else 3.0
    while pos < END - 0.6:
        n = int(beat * SR * .5); tt = np.arange(n) / SR
        add(pos, np.sin(2 * np.pi * hz(bass[int(pos // CH) % 4] + 12) * tt) * np.exp(-tt * 7) * 0.08); pos += beat / 2

# --- hits on every cut, riser + silence + boom into the end card ---
for c in CUES[1:-1]:
    n = int(1.6 * SR); tt = np.arange(n) / SR
    hit = np.sin(2 * np.pi * (55 + 70 * np.exp(-tt * 18)) * tt) * np.exp(-tt * 4.5) * (0.22 if PRESET != 'piano' else 0.1)
    swell = lowpass(rng.standard_normal(n), 3000) * np.exp(-tt * 6) * 0.03
    add(c, hit + swell)
riser_n = int(2.4 * SR); rs = END - 0.45 - 2.4
if rs > 0:
    nz = lowpass(rng.standard_normal(riser_n), 2400) * np.linspace(0, 1, riser_n) ** 2.2 * (0.13 if PRESET != 'piano' else 0.06)
    add(rs, nz)
# duck everything for the beat of silence before the end card
gap0, gap1 = int((END - 0.45) * SR), int(END * SR)
if 0 < gap0 < gap1 <= N:
    out[gap0:gap1] *= np.linspace(1, 0.04, gap1 - gap0)[:, None]
    tail = min(N, gap1 + int(1.2 * SR)); out[gap1:tail] *= np.linspace(0.3, 1, tail - gap1)[:, None]
for at, amp in ((0.3, .35), (END, .55)):
    n = int(4.5 * SR); tt = np.arange(n) / SR
    add(at, np.sin(2 * np.pi * (34 + 55 * np.exp(-tt * 7)) * tt) * np.exp(-tt * 1.3) * amp)
# final chord ring on the end card
n = int(min(DUR - END, 8) * SR)
if n > 0:
    tt = np.arange(n) / SR; ch = chords[0] if PRESET != 'piano' else chords[0]
    ring = sum(np.sin(2 * np.pi * hz(m + 12) * tt) for m in ch) * np.exp(-tt * .6) * 0.025 * env(n, .3, 1.5)
    add(END + .05, ring)

# --- space + master ---
d = int(beat * .75 * SR); wet = np.zeros_like(out); wet[d:, 0] = out[:-d, 1]; wet[d:, 1] = out[:-d, 0]; out += wet * .2
fi, fo = int(.8 * SR), int(2.5 * SR); fade = np.ones(N); fade[:fi] = np.linspace(0, 1, fi); fade[-fo:] = np.linspace(1, 0, fo); out *= fade[:, None]
out /= np.max(np.abs(out)) / 0.89
with wave.open(OUT, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((out * 32767).astype('<i2').tobytes())
print('music', PRESET, f'{DUR:.1f}s', 'cues', ', '.join(f'{c:.2f}' for c in CUES))
