import json, os, sys, base64, time, wave, urllib.request, urllib.error, subprocess
# usage: python3 tts.py cues.json outdir
cues = json.load(open(sys.argv[1])); out = sys.argv[2]; os.makedirs(out, exist_ok=True)
project = subprocess.check_output(['gcloud', 'config', 'get', 'project'], text=True).strip()
token = subprocess.check_output(['gcloud', 'auth', 'print-access-token'], text=True).strip()
def synth(c, model, voice):
    v = {'languageCode': 'en-US', 'name': voice}
    inp = {'text': c['text']}
    if model:
        v['modelName'] = model
        inp['prompt'] = c.get('style', '')
    body = json.dumps({'input': inp, 'voice': v, 'audioConfig': {'audioEncoding': 'LINEAR16', 'sampleRateHertz': 24000}}).encode()
    req = urllib.request.Request('https://texttospeech.googleapis.com/v1/text:synthesize', data=body, headers={
        'Authorization': 'Bearer ' + token, 'x-goog-user-project': project, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return base64.b64decode(json.load(r)['audioContent'])
for c in cues:
    path = os.path.join(out, c['id'] + '.wav')
    if os.path.exists(path) and not os.environ.get('FORCE'): continue
    tries = [(c.get('model'), c['voice'])] if c.get('model') else []
    tries.append((None, c['fallback']))
    for model, voice in tries:
        ok = False
        for a in range(4):
            try:
                wav = synth(c, model, voice); ok = True; break
            except urllib.error.HTTPError as e:
                msg = e.read().decode()[:200]
                print('ERR', c['id'], model, e.code, msg, flush=True)
                if e.code in (429, 500, 503): time.sleep(8 + a * 10); continue
                break
        if ok: break
    if not ok: raise SystemExit('failed ' + c['id'])
    open(path, 'wb').write(wav)
    with wave.open(path) as w: d = w.getnframes() / w.getframerate()
    print('OK', c['id'], model or voice, round(d, 2), flush=True)
    time.sleep(2)
