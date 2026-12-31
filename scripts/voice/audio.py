import subprocess, numpy as np, pyloudnorm as pyln
from scipy.signal import butter, sosfiltfilt, resample_poly
SR = 24000
def resample(a, sr):
    from math import gcd
    if sr == SR: return a
    g = gcd(sr, SR); return resample_poly(a, SR // g, sr // g).astype(np.float32)
def trim(a, sr=SR, floor=-42, head=.03, tail=.09):
    n = int(sr * .01); f = np.array([np.sqrt(np.mean(a[i:i+n]**2) + 1e-12) for i in range(0, len(a), n)])
    on = np.where(20*np.log10(f / f.max()) > floor)[0]
    s, e = max(0, on[0]*n - int(head*sr)), min(len(a), (on[-1]+1)*n + int(tail*sr))
    a = a[s:e].copy(); k = int(.008*sr); a[:k] *= np.linspace(0, 1, k); k = int(.04*sr); a[-k:] *= np.linspace(1, 0, k)
    return a
def lufs(a, sr=SR):                      # short clips are repeated so the meter has enough to gate
    return pyln.Meter(sr).integrated_loudness(np.tile(a, int(np.ceil(3*sr/len(a)))))
def peak(a): return 20*np.log10(np.abs(resample_poly(a, 4, 1)).max() + 1e-9)
def limit(a, ceil_db=-1.5, sr=SR):       # look-ahead peak limiter
    from scipy.ndimage import maximum_filter1d, uniform_filter1d
    c = 10**(ceil_db/20)*.97; w = int(.005*sr)
    g = np.minimum(1, c/np.maximum(maximum_filter1d(np.abs(a), 2*w+1), 1e-9))
    return a*uniform_filter1d(g, w)
def finish(a, sr, target=-16.0):
    a = resample(np.asarray(a, np.float32), sr); a = a - a.mean()
    a = sosfiltfilt(butter(2, 75, 'highpass', fs=SR, output='sos'), a)
    a = trim(a)
    for _ in range(8): a = limit(a * 10**((target - lufs(a))/20))
    return a.astype(np.float32)
def mp3(a, path, kbps=56, sr=SR, tags=()):
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','f32le','-ar',str(sr),'-ac','1','-i','-',
        '-map_metadata','-1','-write_xing','1','-codec:a','libmp3lame','-b:a',f'{kbps}k',*tags,path], input=np.asarray(a,np.float32).tobytes(), check=True)
def load(path):
    r = subprocess.run(['ffmpeg','-loglevel','error','-i',path,'-f','f32le','-ac','1','-ar',str(SR),'-'],capture_output=True,check=True).stdout
    return np.frombuffer(r, np.float32)
def quiet_runs(a, sr=SR, floor=-36):
    n = int(sr*.005); f = np.array([np.sqrt(np.mean(a[i:i+n]**2)+1e-12) for i in range(0, len(a), n)]); q = 20*np.log10(f/np.percentile(f, 95)) < floor
    out, s = [], None
    for i, x in enumerate(list(q)+[False]):
        if x and s is None: s = i
        elif not x and s is not None: out.append((s*.005, i*.005)); s = None
    return out
def cut_after(a, expect, sr=SR):
    """Cut a word out of a carrier sentence at the pause nearest the carrier's own length."""
    r = [(e-s - .5*abs((s+e)/2-expect), s, e) for s, e in quiet_runs(a, sr) if expect*.7 < (s+e)/2 < expect*1.3 and e-s >= .03]
    if not r: return None
    _, s, e = max(r); return a[int(max(s, e-.05)*sr):]
