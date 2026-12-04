"""作品文件路径解析。

项目改名后，历史任务里存的仍是旧的 <旧项目名>_opt 前缀（目录已经跟着改名了），
直接按 URL 拼路径会 404 / 找不到作品文件。这里统一做兜底：
先按原路径找，找不到就按「任务目录 / 文件名」在所有 *_opt 目录里找一遍。
"""
from pathlib import Path
from urllib.parse import unquote

from config import DATA_DIR, OUTPUT_DIR


def _parts(raw: str) -> list[str]:
    return [p for p in unquote(str(raw)).replace("\\", "/").split("/") if p and p not in (".", "..")]


def _inside(base: Path, parts: list[str]) -> Path | None:
    if not parts:
        return None
    target = base.joinpath(*parts).resolve()
    if base.resolve() not in target.parents:
        return None
    return target if target.is_file() else None


def _search_other_projects(parts: list[str]) -> Path | None:
    """前缀失效时的兜底：按最后两段（任务目录 + 文件名）跨项目目录找。"""
    if len(parts) < 2:
        return None
    task_dir, filename = parts[-2], parts[-1]
    try:
        folders = [p for p in DATA_DIR.iterdir() if p.is_dir() and p.name.endswith("_opt")]
    except OSError:
        return None
    for folder in folders:
        candidate = folder / task_dir / filename
        if candidate.is_file():
            return candidate.resolve()
    return None


def resolve_output_file(raw: str) -> Path | None:
    """`/api/output/<项目_opt>/<任务>/<文件>` 或 `<项目_opt>/<任务>/<文件>` → 本地文件。"""
    text = str(raw or "")
    for prefix in ("/api/output/", "api/output/"):
        if text.startswith(prefix):
            text = text[len(prefix):]
            break
    parts = _parts(text)
    found = _inside(DATA_DIR, parts)
    if found:
        return found
    return _search_other_projects(parts)


def resolve_static_output(raw: str) -> Path | None:
    """旧的 /static/outputs/... 地址。"""
    text = str(raw or "")
    marker = "/static/outputs/"
    if marker in text:
        text = text.split(marker, 1)[1]
    parts = _parts(text)
    found = _inside(OUTPUT_DIR, parts)
    if found:
        return found
    return _search_task_dir(parts)


def _search_task_dir(parts: list[str]) -> Path | None:
    if len(parts) < 2:
        return None
    task_dir, filename = parts[-2], parts[-1]
    try:
        folders = [p for p in OUTPUT_DIR.iterdir() if p.is_dir()]
    except OSError:
        return None
    for folder in folders:
        candidate = folder / task_dir / filename
        if candidate.is_file():
            return candidate.resolve()
    return None


def rewrite_output_prefix(text: str, old_folder: str, new_folder: str) -> str:
    """把字符串里的旧项目输出目录前缀换成新的。"""
    if not text or not old_folder or old_folder == new_folder:
        return text
    value = str(text)
    for head in ("/api/output/", "api/output/", "/static/outputs/", "static/outputs/"):
        value = value.replace(f"{head}{old_folder}/", f"{head}{new_folder}/")
    return value


def rewrite_tree(node, old_folder: str, new_folder: str):
    """递归替换 dict / list / str 里的旧目录前缀（任务记录、画布布局都用得上）。"""
    if not old_folder or old_folder == new_folder:
        return node
    if isinstance(node, str):
        return rewrite_output_prefix(node, old_folder, new_folder)
    if isinstance(node, list):
        return [rewrite_tree(item, old_folder, new_folder) for item in node]
    if isinstance(node, dict):
        return {key: rewrite_tree(value, old_folder, new_folder) for key, value in node.items()}
    return node

