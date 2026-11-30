"""Run the pretrained All-In-One structure model on a local audio stream."""
from functools import cached_property
import os
from pathlib import Path
from tempfile import TemporaryDirectory

import soundfile as sf

MODEL = "harmonix-all"


class AudioDecodeError(ValueError):
    """The uploaded audio could not be decoded completely."""


def detect_strong_drums(stem, sample_rate, duration):
    """Return sparse, high-energy attacks from the separated drum track."""
    import numpy as np

    hop = max(1, round(sample_rate * .02))
    count = len(stem) // hop
    if count < 5:
        return []
    samples = stem[:count * hop].astype(np.float32).reshape(count, hop) / 32768
    energy = np.sqrt(np.mean(samples * samples, axis=1))
    novelty = np.maximum(0, energy[2:] - .5 * (energy[1:-1] + energy[:-2]))
    energy_limit = max(.012, float(np.quantile(energy, .91)))
    attack_limit = max(.006, float(np.quantile(novelty, .985)), .18 * float(np.max(novelty)))
    candidates = np.flatnonzero(
        (novelty[1:-1] >= attack_limit)
        & (novelty[1:-1] >= novelty[:-2])
        & (novelty[1:-1] > novelty[2:])
        & (energy[3:-1] >= energy_limit)
    ) + 3
    hits = []
    for frame in candidates:
        time = round(float(frame * hop / sample_rate), 3)
        if time < duration and (not hits or time - hits[-1] >= .70):
            hits.append(time)
    return hits


def analyze_structure(audio, duration):
    import torch
    from allin1_infer.helpers import run_inference
    from allin1_infer.models import load_pretrained_model
    from allin1_infer.spectrogram import extract_spectrograms_from_arrays
    from allin1_infer.stems import DemucsProvider, separate_in_memory
    from demucs_infer.checkpoint_runtime import CheckpointRuntime

    class LocalDemucs(DemucsProvider):
        @cached_property
        def model(self):
            cache = os.environ.get("SHOWCUE_DEMUCS_CACHE")
            return CheckpointRuntime(self.model_name, cache_dir=cache).load_registered_model().to(self.device).eval()

    torch.set_num_threads(min(4, os.cpu_count() or 1))
    with TemporaryDirectory(prefix="showcue-structure-") as directory:
        root = Path(directory)
        wave = root / "track.wav"
        try:
            with sf.SoundFile(audio) as source, sf.SoundFile(
                wave, mode="w", samplerate=source.samplerate, channels=source.channels, subtype="FLOAT"
            ) as target:
                for block in source.blocks(blocksize=262144, dtype="float32", always_2d=True):
                    target.write(block)
        except sf.LibsndfileError as exc:
            raise AudioDecodeError("音频解码失败") from exc
        _, _, arrays, rates = separate_in_memory(
            [wave], root / "stems", device="cpu", provider=LocalDemucs(device="cpu")
        )
        drum_hits = detect_strong_drums(arrays[wave]["drums"], rates[wave], duration)
        spectrogram = extract_spectrograms_from_arrays(arrays, root / "spec", rates)[wave]
        del arrays
        model = load_pretrained_model(model_name=MODEL, device="cpu")
        with torch.no_grad():
            result = run_inference(
                path=wave, spec_path=spectrogram, model=model, device="cpu",
                include_activations=False, include_embeddings=False,
            )

    sections = []
    for row in result.segments:
        start = min(duration, max(0, float(row.start)))
        end = min(duration, max(start, float(row.end)))
        if end <= start:
            continue
        label = str(row.label)
        if sections and sections[-1]["label"] == label and abs(sections[-1]["end"] - start) < 0.02:
            sections[-1]["end"] = end
        else:
            sections.append({"start": start, "end": end, "label": label})
    return {"sections": sections, "drum_hits": drum_hits, "bpm": int(result.bpm) if result.bpm is not None else None, "beats": [float(t) for t in result.beats if 0 <= t < duration], "downbeats": [float(t) for t in result.downbeats if 0 <= t < duration]}

