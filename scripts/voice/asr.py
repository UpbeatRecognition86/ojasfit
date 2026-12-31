"""Offline speech recognisers: Whisper large-v3 (words) and Omnilingual CTC (close to the sounds)."""
import os, numpy as np, sherpa_onnx as so
from engine import M
def whisper(lang):
    d = f'{M}/dl_sherpa-onnx-whisper-large-v3/sherpa-onnx-whisper-large-v3/large-v3'
    return so.OfflineRecognizer.from_whisper(f'{d}-encoder.int8.onnx', f'{d}-decoder.int8.onnx', f'{d}-tokens.txt', language=lang, num_threads=4)
def omni():
    d = f'{M}/dl_sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-int8-2025-11-12/sherpa-onnx-omnilingual-asr-1600-languages-300M-ctc-int8-2025-11-12'
    return so.OfflineRecognizer.from_omnilingual_asr_ctc(f'{d}/model.int8.onnx', f'{d}/tokens.txt', num_threads=4)
def hear(rec, a, sr):
    s = rec.create_stream()
    try: s.set_option('max_tokens_per_second', '30')
    except Exception: pass
    pad = np.zeros(int(sr * .3), np.float32)
    s.accept_waveform(sr, np.concatenate([pad, a.astype(np.float32), pad])); rec.decode_stream(s)
    return s.result.text.strip()
