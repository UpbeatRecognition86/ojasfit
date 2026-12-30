"""Soft mallet sounds, made from sine waves only (no samples). python tools/sfx.py -> sfx/*.mp3
Notes sit between 440 and 1320 Hz: a phone speaker plays little below 400 Hz, and higher sounds shrill."""
import os, json, numpy as np, audio
SR = 44100
N = dict(A4=440, C5=523.25, D5=587.33, E5=659.26, G5=783.99, A5=880, C6=1046.5, E6=1318.5)
def mallet(f, dur=.35, bright=.25, soft=.006):          # wood-bar partials, each dying faster than the one below
    t = np.arange(int(SR*dur))/SR; y = np.zeros_like(t)
    for m, g, d in ((1, 1, 1), (2, .22, .7), (3.93, bright, .28), (9.5, bright*.15, .08)):
        if f*m < 9000: y += g*np.sin(2*np.pi*f*m*t)*np.exp(-t/(dur*.28*d))
    k = int(soft*SR); y[:k] *= .5-.5*np.cos(np.pi*np.arange(k)/k); r = int(.03*SR); y[-r:] *= np.linspace(1, 0, r)
    return y
def mix(*ev):
    n = max(int(s*SR)+len(y) for s, y, g in ev); o = np.zeros(n)
    for s, y, g in ev: i = int(s*SR); o[i:i+len(y)] += y*g
    return o
S = {
 'tick':   (mix((0, mallet(N['E5'], .16, .2), 1)), -9, '3 and 2 before a start or a stop'),
 'tick_1': (mix((0, mallet(N['G5'], .18, .2), 1)), -8, '1, one step higher'),
 'go':     (mix((0, mallet(N['C5'], .5), .7), (0, mallet(N['G5'], .5), .8), (.09, mallet(N['C6'], .55), 1)), -5, 'Work starts: rises'),
 'rest':   (mix((0, mallet(N['G5'], .5, .12, .012), .9), (.14, mallet(N['D5'], .7, .1, .012), 1)), -7, 'Rest starts: falls'),
 'half':   (mix((0, mallet(N['A5'], .3, .15), .9), (.11, mallet(N['A5'], .35, .15), .7)), -8, 'Halfway or change side: two equal taps'),
 'round':  (mix((0, mallet(N['C5'], .4), .8), (.1, mallet(N['E5'], .4), .85), (.2, mallet(N['G5'], .7), 1)), -6, 'New round: three steps up'),
 'done_rep': (mix((0, mallet(N['D5'], .12, .12), 1)), -12, 'A counted rep or a tap on a button'),
 'finish': (mix((0, mallet(N['C5'], .5), .7), (.12, mallet(N['E5'], .5), .75), (.24, mallet(N['G5'], .6), .8), (.38, mallet(N['C6'], 1.3, .2), 1), (.38, mallet(N['E5'], 1.3, .1), .5), (.38, mallet(N['G5'], 1.3, .1), .5)), -5, 'Workout complete'),
}
if __name__ == '__main__':
    d = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'sfx'); os.makedirs(d, exist_ok=True); info = {}; tot = 0; demo = []
    for k, (y, pk, use) in S.items():
        y = y/np.abs(y).max()*10**(pk/20); audio.mp3(y, f'{d}/{k}.mp3', 64, SR)
        F = np.abs(np.fft.rfft(y))**2; fr = np.fft.rfftfreq(len(y), 1/SR); b = os.path.getsize(f'{d}/{k}.mp3'); tot += b
        info[k] = dict(use=use, ms=round(len(y)/SR*1000), peak_db=pk, bytes=b, above_400Hz=round(float(F[fr > 400].sum()/F.sum()), 3), above_3kHz=round(float(F[fr > 3000].sum()/F.sum()), 3)); print(k, info[k])
    z = lambda s: np.zeros(int(SR*s))
    T = lambda k: S[k][0]/np.abs(S[k][0]).max()*10**(S[k][1]/20)
    def sec(k): y = T(k); return np.concatenate([y, z(max(0, 1-len(y)/SR))])
    audio.mp3(np.concatenate([sec('tick'), sec('tick'), sec('tick_1'), sec('go'), z(.8), sec('half'), z(.8), sec('tick'), sec('tick'), sec('tick_1'), sec('rest'), z(.8), sec('round'), z(.8), T('finish')]), f'{d}/_all-in-order.mp3', 96, SR)
    json.dump(info, open(f'{d}/sfx.json', 'w'), indent=1); print('total bytes', tot)
