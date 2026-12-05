import base64, json, os, sys, time, threading
from playwright.sync_api import sync_playwright
URL = 'https://speakcanvas-1001667344643.asia-southeast1.run.app/'
AUD = sys.argv[1]; OUT = sys.argv[2]
os.makedirs(OUT + '/frames', exist_ok=True)
events = []; frames = []; net = {'inflight': 0, 'done': [], 'last': 0.0}
def mark(name, **kw):
    events.append({'t': time.time(), 'name': name, **kw}); print('EV', name, kw, flush=True)
FAKE_MIC = """(() => {
  let ctx, dest;
  const ensure = () => { if (!ctx) { ctx = new AudioContext({sampleRate: 48000}); dest = ctx.createMediaStreamDestination(); } return ctx; };
  const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => { if (c && c.audio) { ensure(); await ctx.resume(); return dest.stream; } return orig(c); };
  window.__say = async (b64) => {
    ensure(); await ctx.resume();
    const bin = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
    const ab = await ctx.decodeAudioData(bin.buffer);
    const s = ctx.createBufferSource(); s.buffer = ab; s.connect(dest); s.start();
    await new Promise(r => s.onended = r); return ab.duration;
  };
})();"""
with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--force-color-profile=srgb'])
    ctx = b.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1)
    ctx.grant_permissions(['microphone'], origin=URL.rstrip('/'))
    ctx.add_init_script(FAKE_MIC)
    page = ctx.new_page()
    def on_req(r):
        if '/api/utterance' in r.url or '/api/speech' in r.url: net['inflight'] += 1
    def on_end(r):
        if '/api/utterance' in r.url or '/api/speech' in r.url:
            net['inflight'] -= 1; net['last'] = time.time()
            if '/api/utterance' in r.url: net['done'].append(time.time())
    page.on('request', on_req); page.on('requestfinished', on_end); page.on('requestfailed', on_end)
    page.on('console', lambda m: m.type == 'error' and print('CONSOLE', m.text[:200], flush=True))
    cdp = ctx.new_cdp_session(page)
    lock = threading.Lock()
    def on_frame(f):
        ts = f['metadata'].get('timestamp', time.time())
        n = len(frames)
        open(f'{OUT}/frames/{n:06d}.jpg', 'wb').write(base64.b64decode(f['data']))
        frames.append(ts)
        try: cdp.send('Page.screencastFrameAck', {'sessionId': f['sessionId']})
        except Exception: pass
    cdp.on('Page.screencastFrame', on_frame)
    page.goto(URL, wait_until='networkidle')
    cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 92, 'maxWidth': 1920, 'maxHeight': 1080, 'everyNthFrame': 1})
    def hold(s):
        end = time.time() + s
        while time.time() < end: page.wait_for_timeout(100)
    def status():
        return page.evaluate("document.body.innerText.slice(-400)")
    def say(cid):
        b64 = base64.b64encode(open(f'{AUD}/{cid}.wav', 'rb').read()).decode()
        n0 = len(net['done']); mark('say_start', id=cid)
        dur = page.evaluate('b => window.__say(b)', b64)
        mark('say_end', id=cid, dur=dur)
        end = time.time() + 90
        while len(net['done']) <= n0 and time.time() < end: page.wait_for_timeout(200)
        while time.time() < end and (net['inflight'] > 0 or time.time() - net['last'] < 3.0): page.wait_for_timeout(200)
        mark('canvas_updated', id=cid, utterances=len(net['done']) - n0)
    def click(name, locator):
        try:
            loc = page.locator(locator).first
            loc.wait_for(state='visible', timeout=6000)
            box = loc.bounding_box(); loc.hover(); hold(0.6); loc.click(); mark('click', what=name, box=box); return True
        except Exception as e:
            print('MISS', name, str(e)[:120], flush=True); return False
    hold(4); mark('title')
    click('mic', '[aria-label="Start microphone"]')
    try: page.wait_for_function("/Listening/.test(document.body.innerText)", timeout=25000)
    except Exception: print('NO LISTENING', status(), flush=True)
    mark('listening', status=status()[-120:]); hold(2)
    say('m1_flow'); hold(4)
    click('map', 'button:text-is("Map")'); hold(5)
    say('m2_add'); hold(5)
    say('m3_base'); hold(6)
    click('audit', 'text=/view audit/i'); hold(7)
    page.keyboard.press('Escape'); hold(1)
    page.keyboard.press('2'); hold(2)
    say('m4_change'); hold(8)
    say('m5_venues'); hold(5)
    click('studio', 'text=/^the studio$|^studio$/i'); hold(6)
    page.keyboard.press('4'); hold(5)
    click('trace', 'button:text-is("Trace")'); hold(6)
    page.keyboard.press('Escape'); hold(1)
    click('share', 'button:has-text("Share")'); hold(9)
    mark('end', url=page.url)
    cdp.send('Page.stopScreencast'); hold(1)
    page.screenshot(path=OUT + '/final.png')
    json.dump({'events': events, 'frames': frames}, open(OUT + '/timeline.json', 'w'))
    print('FRAMES', len(frames), 'DONE', flush=True)
    b.close()
