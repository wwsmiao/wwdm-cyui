"""技能库：把 skills/<id>/SKILL.md 变成 Agent 能查、能读的知识包。

目录约定沿用 Claude Code / codex 的写法：

    skills/<id>/SKILL.md        frontmatter 里写 name / description / metadata
    skills/<id>/references/*    细则（按需读，不要一次全塞进上下文）
    skills/<id>/scripts/*       可选脚本（本工具只列出来，不替你执行）

Agent 的系统提示里只放一行摘要（id + 一句话），真要做某类活时再让模型调
read_skill 取全文——7 个技能全文 7 万多字符，一次性塞进去会挤掉画布上下文。
"""
import io
import json
import os
import re
import shutil
import time
import urllib.request
import zipfile
from pathlib import Path

from config import DATA_DIR, SKILLS_DIR

# 允许落盘的文本类型：技能包里的图片 / 视频只用于展示，装进来没意义
TEXT_EXT = {".md", ".markdown", ".json", ".txt", ".mjs", ".js", ".py", ".sh",
            ".yaml", ".yml", ".csv", ".html", ".css"}
SKIP_DIRS = {"assets", "node_modules", ".git"}
MAX_ARCHIVE = 60 * 1024 * 1024      # 下载上限（压缩包）
MAX_FILE = 400 * 1024               # 单文件读取上限
MAX_CONTENT = 12000                 # 返回给模型的正文上限（字符）


class SkillError(Exception):
    """技能操作失败（目录不合法 / 下载失败 / 没有这个技能）。"""


# ---------- frontmatter ----------
def _mini_yaml(raw: str) -> dict:
    """没有 PyYAML 时的兜底：只认 name / description 块 / metadata 里的二级键。"""
    data = {}
    lines = raw.splitlines()
    index = 0
    while index < len(lines):
        line = lines[index]
        match = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if not match:
            index += 1
            continue
        key, value = match.group(1), match.group(2).strip()
        if value in ("|", ">", "|-", ">-"):
            block = []
            index += 1
            while index < len(lines) and (not lines[index].strip() or lines[index].startswith((" ", "\t"))):
                block.append(lines[index].strip())
                index += 1
            data[key] = "\n".join(block).strip()
            continue
        data[key] = value.strip("'\"")
        index += 1
    return data


def parse_frontmatter(text: str) -> tuple:
    """返回 (frontmatter dict, 正文)。"""
    if not text.startswith("---"):
        return {}, text
    end = text.find("\n---", 3)
    if end < 0:
        return {}, text
    raw = text[3:end].strip("\n")
    body = text[end + 4:].lstrip("\n")
    try:
        import yaml
        data = yaml.safe_load(raw) or {}
        if isinstance(data, dict):
            return data, body
    except Exception:
        pass
    return _mini_yaml(raw), body


def _one_line(text: str, limit: int = 160) -> str:
    flat = re.sub(r"\s+", " ", str(text or "")).strip()
    return flat if len(flat) <= limit else flat[:limit].rstrip() + "…"


class SkillLibrary:
    def __init__(self, store=None, root: Path | str | None = None):
        self.store = store
        self.root = Path(root or SKILLS_DIR)

    # ---------- 设置 ----------
    def _settings(self) -> dict:
        if self.store is None:
            return {}
        try:
            return self.store.read().get("skills") or {}
        except Exception:
            return {}

    def _disabled(self) -> set:
        return {str(item) for item in (self._settings().get("disabled") or [])}

    def _edit_settings(self, patch: dict) -> None:
        if self.store is None:
            return

        def edit(state):
            current = dict(state.get("skills") or {})
            current.update(patch)
            state["skills"] = current

        self.store.update(edit)

    # ---------- 读取 ----------
    def _dir_of(self, skill_id: str) -> Path:
        clean = str(skill_id or "").strip().strip("/\\")
        if not clean or clean.startswith(".") or "/" in clean or "\\" in clean:
            raise SkillError("技能 id 不合法")
        path = (self.root / clean).resolve()
        if self.root.resolve() not in path.parents:
            raise SkillError("技能 id 不合法")
        if not path.is_dir():
            raise SkillError(f"没有这个技能：{clean}")
        return path

    def _meta(self, folder: Path) -> dict | None:
        skill_md = folder / "SKILL.md"
        if not skill_md.is_file():
            return None
        try:
            text = skill_md.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            return None
        front, body = parse_frontmatter(text)
        metadata = front.get("metadata") if isinstance(front.get("metadata"), dict) else {}
        files = []
        for path in sorted(folder.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(folder).as_posix()
            if rel.split("/")[0] in SKIP_DIRS:
                continue
            files.append({"path": rel, "size": path.stat().st_size})
        return {
            "id": folder.name,
            "name": str(front.get("name") or folder.name),
            "description": str(front.get("description") or "").strip(),
            "version": str(metadata.get("version") or front.get("version") or ""),
            "triggers": [str(t) for t in (metadata.get("triggers") or [])][:20],
            "files": files,
            "scripts": [f["path"] for f in files if f["path"].startswith("scripts/")],
            "references": [f["path"] for f in files if f["path"].startswith("references/")],
            "size": sum(f["size"] for f in files),
            "content_chars": len(body),
            "includes": [str(x) for x in (front.get("includes") or []) if str(x).strip()][:20],
        }

    def list(self) -> list:
        if not self.root.is_dir():
            return []
        disabled = self._disabled()
        rows = []
        for folder in sorted(self.root.iterdir()):
            if not folder.is_dir():
                continue
            meta = self._meta(folder)
            if not meta:
                continue
            meta["enabled"] = meta["id"] not in disabled
            meta["summary"] = _one_line(meta["description"])
            rows.append(meta)
        # 套件（frontmatter includes）里的环节：标上 parent，界面上折进套件卡片
        parents = {}
        for row in rows:
            for child in row.get("includes") or []:
                if child != row["id"]:
                    parents.setdefault(child, row["id"])
        present = {row["id"] for row in rows}
        for row in rows:
            parent = parents.get(row["id"])
            if parent and parent in present:
                row["parent"] = parent
            row["children"] = [child for child in (row.get("includes") or []) if child in present]
        return rows

    def detail(self, skill_id: str) -> dict:
        folder = self._dir_of(skill_id)
        meta = self._meta(folder)
        if not meta:
            raise SkillError(f"「{skill_id}」里没有 SKILL.md")
        text = (folder / "SKILL.md").read_text(encoding="utf-8", errors="ignore")
        _, body = parse_frontmatter(text)
        meta.update({
            "enabled": meta["id"] not in self._disabled(),
            "summary": _one_line(meta["description"]),
            "content": body[:MAX_CONTENT],
            "truncated": len(body) > MAX_CONTENT,
        })
        return meta

    def read_file(self, skill_id: str, rel_path: str) -> dict:
        folder = self._dir_of(skill_id)
        rel = str(rel_path or "").strip().replace("\\", "/").lstrip("/")
        if not rel or rel.startswith("..") or "/../" in rel:
            raise SkillError("路径不合法")
        target = (folder / rel).resolve()
        if folder.resolve() not in target.parents and target != folder.resolve():
            raise SkillError("路径不合法")
        if not target.is_file():
            raise SkillError(f"没有这个文件：{rel}")
        if target.stat().st_size > MAX_FILE:
            raise SkillError(f"文件太大（{target.stat().st_size // 1024} KB），只读文本细节")
        text = target.read_text(encoding="utf-8", errors="ignore")
        return {
            "skill_id": folder.name,
            "path": rel,
            "size": target.stat().st_size,
            "content": text[:MAX_CONTENT],
            "truncated": len(text) > MAX_CONTENT,
        }

    # ---------- 开关 ----------
    def set_enabled(self, skill_id: str, enabled: bool) -> dict:
        self._dir_of(skill_id)
        disabled = self._disabled()
        if enabled:
            disabled.discard(skill_id)
        else:
            disabled.add(skill_id)
        self._edit_settings({"disabled": sorted(disabled)})
        return {"ok": True, "id": skill_id, "enabled": bool(enabled)}

    def remove(self, skill_id: str, backup: bool = True) -> dict:
        """删技能。默认先整包备份到 data/skills_backup/，删错了还能捞回来。"""
        folder = self._dir_of(skill_id)
        meta = self._meta(folder) or {}
        backup_dir = ""
        if backup:
            stamp = time.strftime("%Y%m%d-%H%M%S")
            dest = Path(DATA_DIR) / "skills_backup" / f"{skill_id}-{stamp}"
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copytree(folder, dest)
            backup_dir = str(dest)
        shutil.rmtree(folder)
        disabled = self._disabled()
        if skill_id in disabled:
            disabled.discard(skill_id)
            self._edit_settings({"disabled": sorted(disabled)})
        return {
            "ok": True, "removed": skill_id, "name": meta.get("name") or skill_id,
            "files": len(meta.get("files") or []),
            "backup": backup_dir,
        }

    # ---------- 现场造一个技能（按用户需求，不依赖仓库） ----------
    _SLUG = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{1,48}$")

    def save_local(self, data: dict) -> dict:
        """把一段 SKILL.md（+ references/ 等文本）写进 skills/<id>/。

        Agent 用它按用户需求现做一个技能；已有同名技能则整份覆盖 SKILL.md、追加/覆盖给定文件。
        """
        raw_id = str(data.get("skill_id") or data.get("id") or "").strip()
        if not self._SLUG.match(raw_id) or raw_id.startswith("."):
            raise SkillError("技能 id 只能用字母数字和 . _ -（2–48 位），例如 meeting-notes")
        skill_id = raw_id
        name = str(data.get("name") or skill_id).strip()[:80] or skill_id
        description = str(data.get("description") or "").strip()[:600]
        content = str(data.get("content") or "").strip()
        if not content:
            raise SkillError("content 不能为空：至少给一段 SKILL.md 正文")
        files = data.get("files") if isinstance(data.get("files"), dict) else {}

        folder = self.root / skill_id
        created = not folder.exists()
        folder.mkdir(parents=True, exist_ok=True)

        if not content.startswith("---"):
            if not description:
                description = _one_line(content, 120)
            desc_block = "\n".join("  " + line for line in description.splitlines()) or "  " + skill_id
            content = (f"---\nname: {name}\ndescription: |\n{desc_block}\n"
                       f"metadata:\n  version: 1.0.0\n---\n\n{content}")
        (folder / "SKILL.md").write_text(content, encoding="utf-8")
        written = ["SKILL.md"]

        for rel, text in files.items():
            rel_path = str(rel or "").strip().replace("\\", "/").lstrip("/")
            if not rel_path or rel_path.startswith("..") or "/../" in rel_path:
                continue
            if os.path.splitext(rel_path)[1].lower() not in TEXT_EXT:
                continue
            target = (folder / rel_path).resolve()
            if folder.resolve() not in target.parents:
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(str(text), encoding="utf-8")
            written.append(rel_path)

        meta = self._meta(folder) or {}
        if skill_id in self._disabled():
            self.set_enabled(skill_id, True)
        return {
            "ok": True, "id": skill_id, "created": created,
            "name": meta.get("name") or name,
            "summary": _one_line(meta.get("description") or description),
            "files": written,
            "chars": int(meta.get("content_chars") or 0),
            "path": str(folder),
        }

    # ---------- 安装 ----------
    @staticmethod
    def _zip_url(url: str) -> tuple:
        """支持 github 仓库地址、owner/repo 简写、直接 zip 地址。"""
        raw = str(url or "").strip()
        if not raw:
            raise SkillError("请填写仓库地址")
        if raw.lower().startswith("http") and raw.lower().endswith(".zip"):
            return raw, raw
        match = re.search(r"github\.com[/:]([\w.-]+)/([\w.-]+?)(?:\.git)?/?$", raw)
        if not match:
            match = re.match(r"^([\w.-]+)/([\w.-]+)$", raw)
        if not match:
            raise SkillError("只认 GitHub 仓库地址（https://github.com/作者/仓库）或 zip 直链")
        owner, repo = match.group(1), match.group(2)
        return (f"https://codeload.github.com/{owner}/{repo}/zip/refs/heads/main",
                f"{owner}/{repo}")

    @staticmethod
    def _fetch(url: str) -> bytes:
        """直连下载：忽略系统代理（代理没开时 urllib 会一路报 ProxyError）。"""
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        request = urllib.request.Request(url, headers={"User-Agent": "wwdm-skills/1.0"})
        try:
            with opener.open(request, timeout=120) as response:
                data = response.read(MAX_ARCHIVE + 1)
        except Exception as exc:
            raise SkillError(f"下载失败：{exc}") from exc
        if len(data) > MAX_ARCHIVE:
            raise SkillError("仓库压缩包超过 60MB，换个小一点的仓库")
        return data

    def install(self, url: str) -> dict:
        candidates = []
        zip_url, label = self._zip_url(url)
        if zip_url.endswith("/heads/main"):
            candidates = [zip_url, zip_url.replace("/heads/main", "/heads/master")]
        else:
            candidates = [zip_url]
        blob = None
        last_error = None
        for item in candidates:
            try:
                blob = self._fetch(item)
                break
            except SkillError as exc:
                last_error = exc
        if blob is None:
            raise SkillError(str(last_error or "下载失败"))
        installed = {}
        backed_up = set()
        overwritten = []
        with zipfile.ZipFile(io.BytesIO(blob)) as archive:
            tops = {name.split("/")[0] for name in archive.namelist() if name}
            prefix = f"{next(iter(tops))}/" if len(tops) == 1 else ""
            skills_prefix = f"{prefix}skills/"
            for info in archive.infolist():
                if info.is_dir():
                    continue
                name = info.filename
                if not name.startswith(skills_prefix):
                    continue
                parts = name[len(skills_prefix):].split("/")
                if len(parts) < 2 or any(p in SKIP_DIRS or p in ("", "..") for p in parts):
                    continue
                if not self._SLUG.match(parts[0]):
                    continue
                if os.path.splitext(parts[-1])[1].lower() not in TEXT_EXT:
                    continue
                skill_folder = self.root / parts[0]
                # 覆盖已有技能前先备份：装错仓库不至于把本地改过的技能冲掉
                if skill_folder.is_dir() and parts[0] not in backed_up:
                    backed_up.add(parts[0])
                    stamp = time.strftime("%Y%m%d-%H%M%S")
                    dest = Path(DATA_DIR) / "skills_backup" / f"{parts[0]}-{stamp}"
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copytree(skill_folder, dest)
                    overwritten.append({"id": parts[0], "backup": str(dest)})
                skill_folder.mkdir(parents=True, exist_ok=True)
                target = skill_folder.joinpath(*parts[1:]).resolve()
                if skill_folder.resolve() not in target.parents:
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.read(info))
                installed[parts[0]] = installed.get(parts[0], 0) + 1
        if not installed:
            raise SkillError("压缩包里没有 skills/<技能名>/SKILL.md，不是技能仓库？")
        self._edit_settings({"repo": str(url).strip()})
        rows = {row["id"]: row for row in self.list()}
        return {
            "ok": True,
            "repo": label,
            "overwritten": overwritten,
            "installed": [
                {"id": sid, "files": count,
                 "name": (rows.get(sid) or {}).get("name", sid),
                 "summary": (rows.get(sid) or {}).get("summary", "")}
                for sid, count in sorted(installed.items())
            ],
        }

    # ---------- 给 Agent 的摘要 ----------
    def prompt_index(self, limit: int = 90) -> str:
        rows = [row for row in self.list() if row["enabled"] and not row.get("parent")]
        if not rows:
            return ""
        lines = ["【技能库】下面这些技能是别人写好的流程手册，用到时先 read_skill 取全文再照着做："]
        for row in rows:
            tip = _one_line(row["summary"], limit)
            kids = row.get("children") or []
            if kids:
                tip += f"（套件含 {'、'.join(kids)}，用 read_skill 按环节 id 单独取）"
            lines.append(f"- {row['id']}：{tip}")
        lines.append(
            "细则（references/ 下的文件）用 read_skill_file 按需读，别一次全读。"
            "技能里给出的脚本本工具不会自动执行，需要跑脚本时把命令告诉用户。"
        )
        return "\n".join(lines)

    def brief(self) -> dict:
        rows = self.list()
        return {
            "root": str(self.root),
            "count": len(rows),
            "enabled": sum(1 for row in rows if row["enabled"]),
            "repo": self._settings().get("repo") or "",
        }


def dump_json(data) -> str:
    """给工具返回值用：中文不转义、紧凑。"""
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))
