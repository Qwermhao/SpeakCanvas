import json, re, subprocess, wave, sys
import numpy as np
R = '/tmp/v4'; AUD = R + '/aud'; SR = 24000
plan = json.load(open(R + '/plan.json'))
TEXT = {c['id']: c['text'] for f in ('mic.json', 'narr.json') for c in json.load(open(f'{R}/{f}'))}
def probe(p): return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]))
INTRO, OUTRO, X1, X2 = probe(R + '/intro.mp4'), probe(R + '/outro.mp4'), 0.6, 0.8
SCREEN = probe(R + '/screen.mp4')
s_off = INTRO - X1; o_off = s_off + SCREEN - X2; TOTAL = o_off + OUTRO
print('total', round(TOTAL, 1))
def wav(name):
    with wave.open(f'{AUD}/{name}.wav') as w:
        a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    idx = np.where(np.abs(a) > 0.01)[0]
    return a[max(0, idx[0] - 600): idx[-1] + 2400] if len(idx) else a
placed = [('narr', 'n0_open', 1.0)] + [(k, c, s_off + t) for k, c, t, d in plan['audio']] + [('narr', 'n9_end', o_off + 1.2)]
mix = np.zeros(int((TOTAL + 1) * SR), np.float32)
for kind, cid, t in placed:
    a = wav(cid) * (0.9 if kind == 'mic' else 1.0)
    i = int(t * SR); mix[i:i + len(a)] += a[:len(mix) - i]
# soft ambient pad (A add9), very low, slow swell
tt = np.arange(len(mix)) / SR
pad = sum(np.sin(2 * np.pi * f * tt + p) * g for f, p, g in [(110, 0, 1), (164.81, 1, .7), (220, 2, .5), (246.94, 3, .35), (329.63, 4, .25)])
pad *= (0.6 + 0.4 * np.sin(2 * np.pi * tt / 11)) * 0.006
env = np.clip(tt / 3, 0, 1) * np.clip((TOTAL - tt) / 3, 0, 1)
mix += pad * env
mix = mix[:int(TOTAL * SR)]
mix /= max(1.0, np.abs(mix).max() / 0.95)
with wave.open(R + '/mix.wav', 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype(np.int16).tobytes())
# captions
def ts(x): h = int(x // 3600); m = int(x % 3600 // 60); s = x % 60; return f'{h}:{m:02d}:{s:05.2f}'
ass = ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1920', 'PlayResY: 1080', '', '[V4+ Styles]',
 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
 'Style: Narr,Lora,40,&H00E9EFF2,&H00E9EFF2,&H00000000,&H96000000,0,1,0,0,100,100,0,0,1,2.2,1.2,8,300,300,84,1',
 'Style: Mic,DejaVu Sans Mono,22,&H0088AE5B,&H0088AE5B,&H00000000,&H64000000,0,0,0,0,100,100,2,0,3,10,0,7,0,0,0,1',
 '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text']
for kind, cid, t in placed:
    d = len(wav(cid)) / SR
    if kind == 'mic':
        if t < s_off: continue
        ass.append(f'Dialogue: 1,{ts(t - 0.2)},{ts(t + d + 0.3)},Mic,,0,0,0,,{{\\pos(128,150)\\fad(200,250)}}●  STUDENT SPEAKING  ·  LIVE MIC → CLOUD RUN')
        continue
    parts = [p for p in re.split(r'(?<=[.?!])\s+', TEXT[cid]) if p]
    tot = sum(len(p) for p in parts); cur = t
    for p in parts:
        pd = d * len(p) / tot
        ass.append(f'Dialogue: 0,{ts(cur)},{ts(cur + pd + 0.15)},Narr,,0,0,0,,{{\\fad(150,150)}}{p}')
        cur += pd
open(R + '/captions.ass', 'w').write('\n'.join(ass) + '\n')
out = sys.argv[1] if len(sys.argv) > 1 else R + '/SpeakCanvas-Demo-v4.mp4'
fc = (f'[0:v][1:v]xfade=transition=fade:duration={X1}:offset={INTRO - X1}[a];'
      f'[a][2:v]xfade=transition=fade:duration={X2}:offset={o_off}[b];'
      f'[b]ass={R}/captions.ass:fontsdir=/usr/share/fonts/truetype/google-fonts,format=yuv420p[v]')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', R + '/intro.mp4', '-i', R + '/screen.mp4', '-i', R + '/outro.mp4', '-i', R + '/mix.wav',
    '-filter_complex', fc, '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-t', f'{TOTAL:.2f}', out], check=True)
print('wrote', out, round(TOTAL, 1))
