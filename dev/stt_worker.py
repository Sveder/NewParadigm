"""Speech to text worker for the dev server (faster-whisper, CPU, offline).
Reads one JSON line per request on stdin: {"id": .., "wav": path}. Writes {"id", "text", "lang", "secs"}.
The model loads once. Audio never leaves this machine."""
import json, os, sys, time
from faster_whisper import WhisperModel

model_name = os.environ.get("NP_STT_MODEL", "base")
t0 = time.time()
model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=int(os.environ.get("NP_STT_THREADS", "4")))
print(json.dumps({"ready": model_name, "load_secs": round(time.time() - t0, 2)}), flush=True)
for line in sys.stdin:
    try:
        req = json.loads(line)
        t = time.time()
        segs, info = model.transcribe(req["wav"], beam_size=1, vad_filter=True, language=req.get("lang") or None)
        text = " ".join(s.text.strip() for s in segs).strip()
        print(json.dumps({"id": req["id"], "text": text, "lang": info.language, "secs": round(time.time() - t, 2)}), flush=True)
    except Exception as e:  # keep the worker alive
        print(json.dumps({"id": req.get("id") if isinstance(req, dict) else None, "error": str(e)[:200]}), flush=True)
    finally:
        try: os.unlink(req["wav"])
        except Exception: pass
