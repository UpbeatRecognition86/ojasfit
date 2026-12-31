"""Speech engines used by the voice pack. Every engine returns (mono float32, sample rate)."""
import os, re, numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
M = os.path.join(ROOT, 'models')
_k = _s = None

def kokoro():
    global _k
    if _k is None:
        from kokoro_onnx import Kokoro
        _k = Kokoro(f'{M}/kokoro-v1.0.onnx', f'{M}/voices-v1.0.bin')
    return _k

def _super():
    global _s
    if _s is None:
        import sherpa_onnx as so
        d = f'{M}/dl_sherpa-onnx-supertonic-3-tts-int8-2026-05-11/sherpa-onnx-supertonic-3-tts-int8-2026-05-11'
        c = so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(supertonic=so.OfflineTtsSupertonicModelConfig(
            duration_predictor=f'{d}/duration_predictor.int8.onnx', text_encoder=f'{d}/text_encoder.int8.onnx',
            vector_estimator=f'{d}/vector_estimator.int8.onnx', vocoder=f'{d}/vocoder.int8.onnx',
            tts_json=f'{d}/tts.json', unicode_indexer=f'{d}/unicode_indexer.bin', voice_style=f'{d}/voice.bin'), num_threads=4))
        _s = so.OfflineTts(c)
    return _s

def plain(t): return re.sub(r'\[\[(.*?)\|.*?\]\]', r'\1', t)
def phon(text, l):
    text = text.replace('।', '.')            # espeak reads a lone danda aloud
    parts = re.split(r'(\[\[.*?\]\])', text)
    return ''.join(p[2:-2].split('|')[1] if p.startswith('[[') else (' ' if p[:1] == ' ' else '') + kokoro().tokenizer.phonemize(p, l) + (' ' if p[-1:] == ' ' else '') for p in parts if p.strip() or p == ' ')

def synth(text, voice, lang, speed=1.0, gap=0.0):
    if voice.startswith('st'):                      # st0..st9: Supertonic 3 preset
        import sherpa_onnx as so
        g = so.GenerationConfig(); g.sid = int(voice[2:]); g.speed = speed; g.num_steps = 12; g.extra = {'lang': lang}
        a = _super().generate(plain(text).replace('।', '.'), g)
        return np.array(a.samples, dtype=np.float32), a.sample_rate
    l = 'hi' if lang == 'hi' else 'en-gb' if voice[0] == 'b' else 'en-us'
    a, sr = kokoro().create(phon(text, l), voice=voice, speed=speed, lang=l, is_phonemes=True, sentence_pause=gap)
    return a.astype(np.float32), sr

CARRIER = {'hi': 'बहुत बढ़िया।', 'en': 'Very good.'}
_len = {}
def synth_name(text, voice, lang, speed=1.0):
    """A word said alone comes out clipped, so it is spoken after a short sentence and cut out."""
    import audio
    if voice.startswith('st'): return synth(text, voice, lang, speed)
    k = (voice, lang, speed)
    if k not in _len: _len[k] = len(synth(CARRIER[lang], voice, lang, speed)[0]) / audio.SR
    for tail in ('! … ', '. — ', '. '):
        a, sr = kokoro().create(phon(CARRIER[lang][:-1], LC(voice, lang)) + tail + phon(text, LC(voice, lang)), voice=voice, speed=speed, is_phonemes=True)
        b = audio.cut_after(a, _len[k] - .05)
        if b is not None and len(b) > .3*sr: return b, sr
    print('   no clean cut, said alone:', voice, text); return synth(text, voice, lang, speed)
def LC(voice, lang): return 'hi' if lang == 'hi' else 'en-gb' if voice[0] == 'b' else 'en-us'
def synth_lead(text, voice, lang, speed=1.0):
    """A line that runs into a move's name: spoken with a name after it, and the name cut off."""
    import audio
    if voice.startswith('st'): return synth(text, voice, lang, speed)
    a0, sr = synth(text, voice, lang, speed); want = len(a0)/sr
    a, sr = synth(text + (' [[पुश-अप|pˈʊʃˌʌp]]।' if lang == 'hi' else ' push-ups.'), voice, lang, speed)
    r = [(e-s - .4*abs(s-want), s, e) for s, e in audio.quiet_runs(a, sr) if want*.75 < s < want*1.15 and e-s >= .025]
    if not r: print('   no clean cut, lead alone:', voice, text); return a0, sr
    return a[:int((max(r)[1]+.03)*sr)], sr
