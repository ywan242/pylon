# What's said in a recording, each word with its time (pyl video words: src/video-main.js runs it with uv).
#   hear.py <file> <folder for the model> [<language, like en>]
# Prints "at <seconds> <length>" as it goes on, then one line of JSON: {"language": …, "words": [[from, to, word], …]}.
import json, sys
import av
import numpy as np
from faster_whisper import WhisperModel, BatchedInferencePipeline

file, folder, lang = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else None) or None
# The sound as the model wants it: one channel, 16,000 samples a second. Read here, as faster-whisper's own reader
# only works with some versions of av.
def sound(path):
    out = []
    to = av.AudioResampler(format='s16', layout='mono', rate=16000)
    with av.open(path) as f:
        for frame in f.decode(audio=0):
            frame.pts = None
            out += [x.to_ndarray().reshape(-1) for x in to.resample(frame)]
    out += [x.to_ndarray().reshape(-1) for x in to.resample(None)]
    return np.concatenate(out).astype(np.float32) / 32768.0

model = WhisperModel('small', device='cpu', compute_type='int8', download_root=folder)
parts, info = BatchedInferencePipeline(model=model).transcribe(sound(file), language=lang, word_timestamps=True, batch_size=8)
words = []
for p in parts:
    for w in p.words or []:
        t = w.word.strip()
        if t:
            words.append([round(float(w.start), 2), round(float(max(w.end, w.start + 0.02)), 2), t])
    print('at', round(float(p.end), 1), round(float(info.duration), 1), flush=True)
print(json.dumps({'language': info.language, 'words': words}, ensure_ascii=False), flush=True)
