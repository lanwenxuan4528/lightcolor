from pathlib import Path
from shutil import copyfileobj
from tempfile import NamedTemporaryFile
from threading import Lock
import logging
from typing import Annotated
from uuid import uuid4

import soundfile as sf
from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from .structure import MODEL, AudioDecodeError, analyze_structure

app = FastAPI(title="音乐舞台灯光预测")
WEB = Path(__file__).resolve().parents[2] / "docs"
WORKBENCH = WEB / "index.html"
app.mount("/static", StaticFiles(directory=WEB), name="static")
structure_lock = Lock()
job_lock = Lock()
structure_jobs = {}
FORMATS = {".wav": {"WAV", "WAVEX", "RF64"}, ".mp3": {"MP3", "MPEG"}, ".flac": {"FLAC"}}


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/")
def workbench():
    return RedirectResponse("/static/index.html")


def read_info(file):
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in FORMATS:
        raise HTTPException(415, "请选择 MP3、WAV 或 FLAC 文件")
    if (file.size or 0) > 100 * 1024**2:
        raise HTTPException(413, "音频文件超过 100 MiB")
    try:
        info = sf.info(file.file)
        file.file.seek(0)
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(422, "无法读取音频文件") from exc
    if info.format not in FORMATS[suffix] or not 0 < info.duration <= 1800:
        raise HTTPException(422, "音频格式需匹配扩展名，时长需大于 0 且不超过 30 分钟")
    return {"name": file.filename, "duration": info.duration, "sampleRate": info.samplerate}


@app.post("/api/audio/info")
def audio_info(file: Annotated[UploadFile, File()]):
    return read_info(file)


@app.post("/api/structure")
def structure(file: Annotated[UploadFile, File()]):
    info = read_info(file)
    if not structure_lock.acquire(blocking=False):
        raise HTTPException(409, "本机模型正在分析另一首歌，请稍后再试")
    try:
        result = analyze_structure(file.file, info["duration"])
    except ImportError as exc:
        raise HTTPException(503, "本地结构模型依赖未安装，请查看 README 的模型分段章节") from exc
    except (OSError, RuntimeError, ValueError) as exc:
        logging.getLogger(__name__).exception("Music structure analysis failed")
        raise HTTPException(500, "本地结构模型运行失败，请查看启动窗口中的详细错误") from exc
    finally:
        structure_lock.release()
    return {"model": "All-In-One " + MODEL, **result}


def run_model_job(job_id, path, duration, model_name, analyze_audio):
    state = {"status": "failed", "detail": "本地模型运行失败，请检查启动窗口"}
    try:
        with path.open("rb") as audio:
            result = analyze_audio(audio, duration)
        state = {"status": "complete", "model": model_name, **result}
    except AudioDecodeError:
        state.update(code='audio_decode_failed', detail='本地模型无法解码此音频')
        logging.getLogger(__name__).exception('Music structure audio decode failed')
    except ImportError:
        state["detail"] = "本地模型依赖未安装，请查看 README 的模型安装说明"
    except Exception:
        logging.getLogger(__name__).exception("Music structure job failed")
    finally:
        try:
            path.unlink(missing_ok=True)
        except OSError:
            logging.getLogger(__name__).exception("Could not remove staged audio")
        with job_lock:
            structure_jobs[job_id] = state
        structure_lock.release()


def submit_model_job(file, tasks, model_name, analyze_audio):
    info = read_info(file)
    if not structure_lock.acquire(blocking=False):
        raise HTTPException(409, "本机模型正在分析另一首歌，请稍后再试")
    path = None
    try:
        with NamedTemporaryFile(prefix="showcue-upload-", delete=False) as staged:
            path = Path(staged.name)
            copyfileobj(file.file, staged, length=262144)
        job_id = uuid4().hex
        with job_lock:
            structure_jobs[job_id] = {"status": "running"}
            while len(structure_jobs) > 8:
                structure_jobs.pop(next(iter(structure_jobs)))
        tasks.add_task(run_model_job, job_id, path, info["duration"], model_name, analyze_audio)
        return {"id": job_id}
    except Exception:
        try:
            if path:
                path.unlink(missing_ok=True)
        finally:
            structure_lock.release()
        raise


@app.post("/api/structure/jobs", status_code=202)
def submit_structure_job(file: Annotated[UploadFile, File()], tasks: BackgroundTasks):
    return submit_model_job(file, tasks, "All-In-One " + MODEL, analyze_structure)


@app.get("/api/structure/jobs/{job_id}")
def get_structure_job(job_id: str):
    with job_lock:
        state = structure_jobs.get(job_id)
    if state is None:
        raise HTTPException(404, "模型任务已失效，请重新分析")
    return state



@app.post("/api/lighting/export", status_code=201)
def export_lighting(payload: dict):
    import json
    from datetime import datetime

    encoded = json.dumps(payload, ensure_ascii=False, indent=2)
    if len(encoded.encode("utf-8")) > 2 * 1024**2:
        raise HTTPException(413, "灯光时间表超过 2 MiB")

    directory = WEB.parent / "exports"
    directory.mkdir(exist_ok=True)
    name = f"lighting-{datetime.now():%Y%m%d-%H%M%S}-{uuid4().hex[:8]}.json"
    (directory / name).write_text(encoded, encoding="utf-8")
    return {"file": "exports/" + name}

