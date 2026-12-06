"""把多个视频作品按顺序拼成一条成片（本地 ffmpeg，不走 ComfyUI）。

用途：AI 短剧流水线的最后一步——逐镜生成完，合成一条完整片子。

做法：
1. 每段先归一（统一分辨率 / 24fps / 补静音轨），避免 concat 时音视频流不一致；
2. 用 concat demuxer 直接 -c copy 拼接，速度快、不再二次压缩画质；
3. 结果作为一条普通视频作品落进项目，和正常生成的作品一样能预览、下载、继续加工。
"""
from __future__ import annotations

import json
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from urllib.parse import quote, unquote

from config import DATA_DIR
from core.naming import output_name
from core.video_frames import _ffmpeg, _ffprobe

TARGET_FPS = 24


class VideoConcatError(Exception):
    """拼接失败（来源不存在 / ffmpeg 报错）。"""


def _run(args: list, timeout: int = 900) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, timeout=timeout,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def _probe(ffmpeg: str, path: Path) -> dict:
    probe = _ffprobe(ffmpeg)
    if not probe:
        return {}
    try:
        out = _run([probe, "-v", "error", "-show_entries",
                    "stream=codec_type,width,height,nb_frames,duration",
                    "-show_entries", "format=duration", "-of", "json", str(path)], timeout=60)
        return json.loads(out.stdout.decode("utf-8", "ignore") or "{}")
    except Exception:
        return {}


def _size_of(info: dict) -> tuple:
    for stream in info.get("streams") or []:
        if stream.get("codec_type") == "video":
            return int(stream.get("width") or 0), int(stream.get("height") or 0)
    return 0, 0


def _has_audio(info: dict) -> bool:
    return any(s.get("codec_type") == "audio" for s in (info.get("streams") or []))


def _duration_of(info: dict) -> float:
    try:
        return float((info.get("format") or {}).get("duration") or 0)
    except (TypeError, ValueError):
        return 0.0


def _even(value: int) -> int:
    value = int(value or 0)
    return value - (value % 2) if value % 2 else value


class VideoConcat:
    def __init__(self, projects):
        self.projects = projects

    # ---------- 对外 ----------
    def compose(self, items: list, project_id: str = "", name: str = "") -> dict:
        """items: [{task_id} 或 {url}]，按顺序拼成一条成片。"""
        project = self.projects.get(project_id) or self.projects.active()
        sources = []
        for item in items:
            path = self._local_of(item, project)
            if path is not None:
                sources.append(path)
        if len(sources) < 2:
            raise VideoConcatError("至少要两段视频才能拼接")

        ffmpeg = _ffmpeg()
        task_id = "t_" + uuid.uuid4().hex[:10]
        base = self.projects.output_folder(project["id"])
        folder = base / task_id
        folder.mkdir(parents=True, exist_ok=True)

        try:
            target_w, target_h = 1280, 720
            for path in sources:
                width, height = _size_of(_probe(ffmpeg, path))
                if width and height:
                    target_w, target_h = _even(width), _even(height)
                    break

            parts = []
            for index, path in enumerate(sources):
                part = folder / f"_part{index:02d}.mp4"
                self._normalize(ffmpeg, path, part, target_w, target_h)
                parts.append(part)

            listing = folder / "_list.txt"
            listing.write_text(
                "\n".join(f"file '{part.as_posix()}'" for part in parts) + "\n",
                encoding="utf-8")
            merged = folder / "_merged.mp4"
            result = _run([ffmpeg, "-y", "-v", "error", "-f", "concat", "-safe", "0",
                           "-i", str(listing), "-c", "copy", str(merged)])
            if result.returncode != 0 or not merged.is_file() or merged.stat().st_size < 1024:
                detail = result.stderr.decode("utf-8", "ignore")[-400:]
                raise VideoConcatError(f"ffmpeg 拼接失败：{detail or '输出为空'}")

            stem = str(name or "").strip() or "成片"
            stem = "".join(ch for ch in stem if ch not in '\\/:*?"<>|')[:40] or "成片"
            now = int(time.time())
            final = folder / output_name(stem, 0, 1, ".mp4", now, limit=32)
            shutil.move(str(merged), str(final))
            info = _probe(ffmpeg, final)
            width, height = _size_of(info)
            duration = round(_duration_of(info), 2)
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise
        finally:
            for leftover in folder.glob("_part*.mp4"):
                leftover.unlink(missing_ok=True)
            (folder / "_list.txt").unlink(missing_ok=True)

        task = {
            "id": task_id,
            "project_id": project["id"],
            "prompt": stem,
            "name": stem,
            "workflow": "video-concat",
            "kind": "video",
            "model": "",
            "negative": "",
            "loras": [],
            "width": width,
            "height": height,
            "params": {"sources": [str(item) for item in items], "parts": len(sources), "duration": duration},
            "status": "done",
            "progress": 100,
            "node": "",
            "prompt_id": "",
            "images": [f"/api/output/{quote(base.name)}/{task_id}/{final.name}"],
            "error": "",
            "created_at": now,
            "updated_at": now,
        }
        self.projects.add_task(task)
        return task

    # ---------- 内部 ----------
    def _local_of(self, item, project: dict) -> Path | None:
        """一条来源 → 本地视频文件；找不到就抛错（不要静默少拼一段）。"""
        item = item if isinstance(item, dict) else {"url": str(item)}
        task_id = str(item.get("task_id") or "").strip()
        url = str(item.get("url") or "").strip()
        if task_id and not url:
            task = self.projects.get_task(task_id) or {}
            urls = task.get("images") or []
            url = next((u for u in urls if str(u).lower().endswith((".mp4", ".webm", ".mov", ".mkv"))), "")
            if not url:
                raise VideoConcatError(f"任务 {task_id} 还没有视频结果")
        if not url:
            return None
        text = unquote(url.split("?")[0])
        markers = ("/api/output/", "/static/outputs/")
        for marker in markers:
            if marker in text:
                rel = text.split(marker, 1)[1]
                path = DATA_DIR.joinpath(*rel.split("/"))
                if path.is_file():
                    return path
                raise VideoConcatError(f"找不到视频文件：{rel}")
        raise VideoConcatError("只支持拼接本项目生成的视频作品")

    def _normalize(self, ffmpeg: str, source: Path, target: Path, width: int, height: int) -> None:
        info = _probe(ffmpeg, source)
        has_audio = _has_audio(info)
        scale = (f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                 f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={TARGET_FPS}")
        args = [ffmpeg, "-y", "-v", "error", "-i", str(source)]
        if not has_audio:
            args += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
        args += ["-vf", scale, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
                 "-pix_fmt", "yuv420p", "-c:a", "aac", "-ar", "48000", "-ac", "2", "-shortest",
                 str(target)]
        result = _run(args)
        if result.returncode != 0 or not target.is_file():
            detail = result.stderr.decode("utf-8", "ignore")[-300:]
            raise VideoConcatError(f"归一化失败（{source.name}）：{detail or '未知错误'}")

