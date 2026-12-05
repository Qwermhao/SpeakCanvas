"""Motion title/end cards rendered frame by frame (1920x1080, 30fps)."""
import math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
W, H, FPS = 1920, 1080, 30
GF = '/usr/share/fonts/truetype/google-fonts/'
def lora(sz, italic=False):
    f = ImageFont.truetype(GF + ('Lora-Italic-Variable.ttf' if italic else 'Lora-Variable.ttf'), sz)
    try: f.set_variation_by_axes([400])
    except Exception: pass
    return f
MONO = lambda sz: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', sz)
POP = lambda sz: ImageFont.truetype(GF + 'Poppins-Light.ttf', sz)
INK = (242, 239, 233); DIM = (168, 163, 155); MUTE = (110, 107, 101); GREEN = (91, 174, 136)
def ease(x): x = max(0, min(1, x)); return 1 - (1 - x) ** 3
def ramp(t, a, d): return ease((t - a) / d)
def bg(t):
    # warm dark vignette with slowly drifting glow (matches the app's cinema atmosphere)
    img = Image.new('RGB', (W, H), (11, 11, 10))
    glow = Image.new('L', (W, H), 0); g = ImageDraw.Draw(glow)
    cx = W * (0.35 + 0.05 * math.sin(t * 0.25)); cy = H * 0.45
    for r, a in [(900, 22), (600, 30), (350, 34)]:
        g.ellipse([cx - r, cy - r * 0.7, cx + r, cy + r * 0.7], fill=a)
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    tint = Image.new('RGB', (W, H), (60, 52, 40))
    return Image.composite(tint, img, glow)
def text(d, img, xy, s, font, color, alpha, anchor='la', dy=0):
    if alpha <= 0: return
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0)); ld = ImageDraw.Draw(layer)
    ld.text((xy[0], xy[1] + dy), s, font=font, fill=color + (int(255 * alpha),), anchor=anchor)
    img.paste(layer, (0, 0), layer)
def render(name, dur, draw):
    os.makedirs(f'/tmp/cards/{name}', exist_ok=True)
    for i in range(int(dur * FPS)):
        t = i / FPS; img = bg(t); draw(img, t, dur); img.save(f'/tmp/cards/{name}/{i:05d}.png')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(FPS), '-i', f'/tmp/cards/{name}/%05d.png',
                    '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-r', str(FPS), f'/tmp/v4/{name}.mp4'], check=True)
def intro(img, t, dur):
    d = ImageDraw.Draw(img); out = 1 - ramp(t, dur - 0.7, 0.7)
    text(d, img, (W // 2, 330), 'SPEAKCANVAS', MONO(22), MUTE, ramp(t, 0.2, 0.8) * out, 'mm')
    text(d, img, (W // 2, 470), 'Speak a plan.', lora(120), INK, ramp(t, 0.6, 1.0) * out, 'mm', dy=30 * (1 - ramp(t, 0.6, 1.0)))
    text(d, img, (W // 2, 610), 'Watch it become a decision.', lora(104, True), DIM, ramp(t, 1.4, 1.0) * out, 'mm', dy=30 * (1 - ramp(t, 1.4, 1.0)))
    # thin rule drawing itself
    p = ramp(t, 2.2, 1.4) * out
    if p > 0:
        d.line([(W // 2 - 300 * p, 720), (W // 2 + 300 * p, 720)], fill=tuple(int(c * 0.5) for c in INK), width=2)
    a = ramp(t, 3.0, 0.8) * out
    text(d, img, (W // 2, 780), 'LIVE ON GOOGLE CLOUD RUN  ·  REAL SPEECH IN  ·  PYTHON-VERIFIED', MONO(20), MUTE, a, 'mm')
    # pulsing mic dot
    if a > 0:
        r = 9 + 3 * math.sin(t * 4); cy = 880
        ring = Image.new('RGBA', img.size, (0, 0, 0, 0)); rd = ImageDraw.Draw(ring)
        rd.ellipse([W // 2 - 26, cy - 26, W // 2 + 26, cy + 26], outline=INK + (int(80 * a),), width=2)
        rd.ellipse([W // 2 - r, cy - r, W // 2 + r, cy + r], fill=INK + (int(230 * a),))
        img.paste(ring, (0, 0), ring)
def outro(img, t, dur):
    d = ImageDraw.Draw(img); out = 1 - ramp(t, dur - 1.0, 1.0)
    text(d, img, (W // 2, 360), 'SpeakCanvas', lora(128), INK, ramp(t, 0.2, 1.0) * out, 'mm', dy=24 * (1 - ramp(t, 0.2, 1.0)))
    text(d, img, (W // 2, 480), 'Say the plan out loud. See whether it holds up.', lora(52, True), DIM, ramp(t, 0.8, 1.0) * out, 'mm')
    p = ramp(t, 1.4, 1.2) * out
    if p > 0: d.line([(W // 2 - 360 * p, 570), (W // 2 + 360 * p, 570)], fill=(90, 88, 84), width=2)
    rows = [('TRY IT', 'speakcanvas-1001667344643.asia-southeast1.run.app'), ('CODE', 'github.com/Qwermhao/SpeakCanvas'),
            ('BUILT WITH', 'Gemini · Google Cloud Run · Python')]
    for k, (lab, val) in enumerate(rows):
        a = ramp(t, 1.8 + 0.35 * k, 0.8) * out; y = 640 + 70 * k
        text(d, img, (W // 2 - 420, y), lab, MONO(20), GREEN if k == 0 else MUTE, a, 'lm', dy=10 * (1 - a))
        text(d, img, (W // 2 - 220, y), val, POP(34), INK, a, 'lm', dy=10 * (1 - a))
if __name__ == '__main__':
    os.makedirs('/tmp/v4', exist_ok=True)
    which = sys.argv[1]; dur = float(sys.argv[2])
    render(which, dur, intro if which == 'intro' else outro)
