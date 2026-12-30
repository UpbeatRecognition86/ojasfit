"""Sample of a real stretch of workout: python tools/demo.py <hi|en> <voice> <out.mp3>"""
import sys, os, json, numpy as np, librosa, audio, render, lines
SCENES = [('get_ready','ex_pushup','reps_10'),('cue_pushup',),('cheer_1',),('last_3',),('rest_open_1',),('next_is_1','ex_plank','secs_30'),('cue_plank',),('last_5',),('round_final',),('done',)]
def build(lang, voice, out):
    parts, clips = [], {}
    for sc in SCENES:
        for i in sc:
            clips[i] = render.clip(i, voice, lang); parts += [clips[i], np.zeros(int(.06*audio.SR), np.float32)]
        parts.append(np.zeros(int(.75*audio.SR), np.float32))
    a = np.concatenate(parts[:-1]).astype(np.float32); audio.mp3(a, out, 96); b = audio.load(out)
    f = []
    for c in clips.values():
        p = librosa.yin(c, fmin=65, fmax=450, sr=audio.SR, frame_length=1024, hop_length=512); r = librosa.feature.rms(y=c, frame_length=1024, hop_length=512)[0]
        n = min(len(p), len(r)); f.append(p[:n][r[:n] > r.max()*.25])
    f = np.concatenate(f); st = 12*np.log2(f/np.median(f)); talk = sum(len(c) for c in clips.values())/audio.SR
    ch = sum(len(lines.BY[i][lang].replace(' ', '')) for i in clips); L = [audio.lufs(c) for c in clips.values()]
    np.savez(out.replace('.mp3', '.npz'), **clips)
    return dict(voice=voice, lang=lang, secs=round(len(b)/audio.SR, 1), lufs=[round(float(min(L)), 1), round(float(max(L)), 1)], peak=round(float(audio.peak(b)), 1), pitch=round(float(np.median(f))), spread=round(float(np.percentile(st, 95)-np.percentile(st, 5)), 1), cps=round(ch/talk, 1))
if __name__ == '__main__': print(build(*sys.argv[1:4]))
