"""Cut the live capture into the final film: pieces, narration timing, audio mix, captions."""
import json, os, re, subprocess, wave, math
import numpy as np
R = '/tmp/v4'; CAP = R + '/cap'; AUD = R + '/aud'; FPS = 30; SR = 24000
tl = json.load(open(CAP + '/timeline.json'))
frames = tl['frames']; T0 = frames[0]
ev = [dict(e, t=e['t'] - T0) for e in tl['events']]
fts = [f - T0 for f in frames]
def E(name, **kw):
    for e in ev:
        if e['name'] == name and all(e.get(k) == v for k, v in kw.items()): return e['t']
def wav(name):
    with wave.open(f'{AUD}/{name}.wav') as w:
        a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    # trim silence
    idx = np.where(np.abs(a) > 0.01)[0]
    return a[max(0, idx[0] - 600): idx[-1] + 2400] if len(idx) else a
def dur(name): return len(wav(name)) / SR

# ---------- plan: ops over raw time ----------
mics = ['m1_flow', 'm2_add', 'm3_base']
narr_anchor = {  # narration id -> raw time it should start (after the canvas reacts)
    'n1_flow': E('canvas_updated', id='m1_flow') - 2.2,
    'n2_add': E('canvas_updated', id='m2_add') - 2.2,
    'n3_base': E('canvas_updated', id='m3_base') - 2.2,
    'n4_audit': (E('click', what='audit') or E('canvas_updated', id='m3_base') + 6) + 0.4,
    'n7_trace': (E('click', what='trace') or E('canvas_updated', id='m5_venues') + 14) + 0.3,
}
cues = []  # (raw_time, kind, id)
for m in mics: cues.append((E('say_start', id=m), 'mic', m))
for n, t in narr_anchor.items(): cues.append((t, 'narr', n))
cues.sort()
# regions to speed up: long processing waits between say_end and canvas update
fast = []
for m in mics:
    a = E('say_end', id=m) + 1.2; b = E('canvas_updated', id=m) - 3.2
    if b - a > 1.0: fast.append((a, b, max(1.0, (b - a) / 2.2)))
# raw cut points
start = E('listening') - 0.6
title_a, title_b = E('title') - 3.0, E('click', what='mic') + 1.0
end = E('click', what='trace') + 9.0
JUMP = (E('say_start', id='m4_change') - 1.2, E('click', what='trace') + 0.45)
ops = [('play', title_a, title_b, 1.0)]
cur = start
events_out = []  # placed audio (kind, id, raw_time) resolved later
pts = sorted(set([c[0] for c in cues] + [x for f in fast for x in f[:2]] + [end]))
def speed_at(t):
    for a, b, s in fast:
        if a <= t < b: return s
    return 1.0
cuts = sorted(set([start, end] + [x for f in fast for x in f[:2]] + [c[0] for c in cues]))
cuts = sorted(set([c for c in cuts if start <= c <= end and not (JUMP[0] < c < JUMP[1])] + list(JUMP)))
ci = 0
for i in range(len(cuts) - 1):
    a, b = cuts[i], cuts[i + 1]
    for c in [c for c in cues if abs(c[0] - a) < 1e-6]:
        ops.append(('cue', c[1], c[2], a))
    if b > a and not (a == JUMP[0] and b == JUMP[1]): ops.append(('play', a, b, speed_at(a)))
# ---------- resolve timeline: insert freezes so voices never overlap ----------
out_t = 0.0; busy = 0.0; seq = []; audio = []
for op in ops:
    if op[0] == 'play':
        _, a, b, s = op; seq.append(('play', a, b, s)); out_t += (b - a) / s
    else:
        _, kind, cid, raw = op; d = dur(cid)
        if busy + 0.35 > out_t:
            gap = busy + 0.35 - out_t; seq.append(('freeze', raw, gap)); out_t += gap
        audio.append((kind, cid, out_t, d)); busy = out_t + d
# final hold so last narration finishes
if busy + 0.8 > out_t: seq.append(('freeze', end, busy + 0.8 - out_t)); out_t = busy + 0.8
screen_len = out_t
print('screen length', round(screen_len, 1))
json.dump({'seq': seq, 'audio': audio}, open(R + '/plan.json', 'w'), indent=1)

# ---------- render screen pieces ----------
def frame_at(t):
    i = int(np.searchsorted(fts, t, side='right')) - 1
    return max(0, i)
lst = open(R + '/screen.txt', 'w')
for k, op in enumerate(seq):
    if op[0] == 'play':
        _, a, b, s = op; i0 = frame_at(a); i1 = frame_at(b)
        times = [a] + [fts[i] for i in range(i0 + 1, i1 + 1)] + [b]
        idx = [i0] + list(range(i0 + 1, i1 + 1))
        for j, fi in enumerate(idx):
            d = (times[j + 1] - times[j]) / s
            if d > 0: lst.write(f"file '{CAP}/frames/{fi:06d}.jpg'\nduration {d:.5f}\n")
    else:
        _, raw, d = op; lst.write(f"file '{CAP}/frames/{frame_at(raw):06d}.jpg'\nduration {d:.5f}\n")
lst.write(f"file '{CAP}/frames/{frame_at(end):06d}.jpg'\n"); lst.close()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', R + '/screen.txt',
    '-vf', 'fps=30,scale=1920:1080:flags=lanczos,format=yuv420p,fade=t=in:st=0:d=0.6', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium',
    R + '/screen.mp4'], check=True)
