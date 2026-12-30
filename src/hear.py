# What's said in a recording, each word with its time (pyl video words: src/video-main.js runs it with uv).
#   hear.py <file> <folder for the model> <file for what's done so far> [<language, like en>]
# Works five minutes at a time and keeps each, so that stopped halfway it goes on from there.
# Prints "at <seconds> <length>" as it goes on, then one line of JSON: {"language": …, "words": [[from, to, word], …]}.
import json, os, subprocess, sys
import av
import numpy as np
from faster_whisper import WhisperModel, BatchedInferencePipeline

file, folder, kept, lang = sys.argv[1], sys.argv[2], sys.argv[3], (sys.argv[4] if len(sys.argv) > 4 else None) or None
RATE, PIECE = 16000, 300
# The sound as the model wants it: one channel, 16,000 samples a second. Read here, as faster-whisper's own reader
# only works with some versions of av.
def sound(path):
    out = []
    to = av.AudioResampler(format='s16', layout='mono', rate=RATE)
    with av.open(path) as f:
        for frame in f.decode(audio=0):
            frame.pts = None
            out += [x.to_ndarray().reshape(-1) for x in to.resample(frame)]
    out += [x.to_ndarray().reshape(-1) for x in to.resample(None)]
    return np.concatenate(out)

# Where a piece that begins at a ends: at the quietest moment of its last 15 seconds, so no word is cut in two.
def end(all, a):
    b = a + PIECE * RATE
    if b + 30 * RATE >= len(all):
        return len(all)
    step = RATE // 5
    last = all[b - 15 * RATE:b].astype(np.float32).reshape(-1, step)
    return b - 15 * RATE + int(np.argmin((last ** 2).mean(axis=1))) * step + step // 2

# Where a word begins: the model counts the silence before one in with it, by up to half a second, and a cut made there
# would lose the word. The start moves past what's quiet beside the word itself, and stays a little before the sound.
def begins(all, a, b):
    # (The model sometimes ends a word after the recording's own end.)
    step, b = RATE // 100, min(b, len(all))
    n = (b - a) // step
    if n < 12:
        return a
    loud = np.sqrt((all[a:a + n * step].astype(np.float32).reshape(-1, step) ** 2).mean(axis=1))
    first = int(np.argmax(loud > loud.max() * 0.03))
    return a + (first - 3) * step if first >= 8 else a

# The Mac's fast cores (the model's own choice is four).
def cores():
    try:
        return int(subprocess.run(['sysctl', '-n', 'hw.perflevel0.physicalcpu'], capture_output=True, text=True).stdout)
    except ValueError:
        return max(1, (os.cpu_count() or 4) // 2)

st = os.stat(file)
mine = [st.st_size, int(st.st_mtime), lang or '']
done = {'of': mine, 'at': 0, 'language': lang, 'words': []}
try:
    with open(kept) as f:
        was = json.load(f)
    if was['of'] == mine:
        done = was
except (OSError, ValueError, KeyError):
    pass

all = sound(file)
model = BatchedInferencePipeline(model=WhisperModel('small', device='cpu', compute_type='int8', download_root=folder, cpu_threads=cores()))
while done['at'] < len(all):
    a = done['at']
    b = end(all, a)
    parts, info = model.transcribe(all[a:b].astype(np.float32) / 32768.0, language=done['language'], word_timestamps=True, batch_size=8)
    for p in parts:
        for w in p.words or []:
            t = w.word.strip()
            if t:
                to = a / RATE + float(max(w.end, w.start + 0.02))
                at = begins(all, a + int(w.start * RATE), int(to * RATE)) / RATE
                done['words'].append([round(at, 2), round(to, 2), t])
        print('at', round(a / RATE + float(p.end), 1), round(len(all) / RATE, 1), flush=True)
    # (A piece where nobody talks says nothing about the language.)
    done['language'] = done['language'] or (info.language if done['words'] else None)
    done['at'] = b
    with open(kept + '.new', 'w') as f:
        json.dump(done, f)
    os.replace(kept + '.new', kept)
print(json.dumps({'language': done['language'], 'words': done['words']}, ensure_ascii=False), flush=True)
