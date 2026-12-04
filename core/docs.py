"""把用户上传的文档抽成纯文本，喂给 AI Agent。

只做「只读抽取」，不落盘：
- 纯文本类（txt / md / json / csv / srt / yaml / html…）自己解码，UTF-8 优先，GBK 兜底
- docx 用标准库 zipfile + 正则解 word/document.xml，不依赖 python-docx
- pdf 尽量用 pypdf；这台机器上 pypdf 装在用户 site 目录（app 用 -s 启动看不到），
  所以这里显式补一次用户 site 路径。都没有就给出可操作的提示，而不是抛一堆栈
"""
from __future__ import annotations

import html
import io
import os
import re
import site
import sys
import zipfile

MAX_BYTES = 20 * 1024 * 1024        # 单个文件 20MB
MAX_CHARS = 120000                  # 抽取上限，前端按需要再截

TEXT_SUFFIX = {
    ".txt", ".text", ".md", ".markdown", ".json", ".csv", ".tsv", ".srt", ".vtt",
    ".log", ".yml", ".yaml", ".xml", ".html", ".htm", ".ini", ".conf", ".py", ".js",
}
HTML_SUFFIX = {".html", ".htm", ".xml"}


class DocsError(Exception):
    """文档读不出来（格式不支持 / 文件损坏）。"""


def _decode(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "gb18030", "gbk", "big5"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", "replace")


def _strip_html(text: str) -> str:
    text = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", text)
    text = re.sub(r"(?s)<br\s*/?>", "\n", text)
    text = re.sub(r"(?s)</(p|div|li|tr|h[1-6])>", "\n", text)
    text = re.sub(r"(?s)<[^>]+>", "", text)
    text = html.unescape(text)
    return _tidy(text)


def _tidy(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _docx_text(data: bytes) -> str:
    """docx 就是 zip：正文在 word/document.xml，按段落 / 单元格还原换行与制表。"""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = [n for n in zf.namelist() if n in ("word/document.xml", "word/footnotes.xml")]
            if not names:
                raise DocsError("这个 docx 里没有正文（可能是空文档或旧版 .doc 改了后缀）")
            chunks = []
            for name in names:
                xml = zf.read(name).decode("utf-8", "ignore")
                xml = re.sub(r"(?s)<w:tab[^>]*/>", "\t", xml)
                xml = re.sub(r"(?s)<w:br[^>]*/>", "\n", xml)
                xml = re.sub(r"(?s)</w:tc>", "\t", xml)
                xml = re.sub(r"(?s)</w:p>", "\n", xml)
                xml = re.sub(r"(?s)</w:tr>", "\n", xml)
                xml = re.sub(r"(?s)<[^>]+>", "", xml)
                chunks.append(html.unescape(xml))
            return _tidy("\n".join(chunks).replace("\t\n", "\n"))
    except zipfile.BadZipFile as exc:
        raise DocsError("这不是有效的 docx 文件（.doc 旧格式请另存为 .docx）") from exc


def _pypdf():
    try:
        import pypdf  # noqa: WPS433
        return pypdf
    except ImportError:
        pass
    # app 用 python -s 启动，用户 site 默认不在 sys.path；而且 PYTHONUSERBASE 会把
    # getusersitepackages() 指到整合包的 cache 目录，所以两处都探一遍
    candidates = [os.environ.get("PYTHONUSERBASE", "")]
    try:
        candidates.insert(0, site.getusersitepackages())
    except Exception:
        pass
    for base in [c for c in candidates if c]:
        folder = base if base.replace("\\", "/").endswith("site-packages") else os.path.join(base, "Python312", "site-packages")
        if not os.path.isdir(folder):
            continue
        if folder not in sys.path:
            site.addsitedir(folder)
    try:
        import pypdf  # noqa: WPS433
        return pypdf
    except Exception:
        return None


def _pdf_text(data: bytes) -> str:
    module = _pypdf()
    if module is None:
        raise DocsError("本机没装 PDF 解析库，暂时读不了 PDF；把剧本另存为 .docx 或 .txt 再传即可")
    try:
        reader = module.PdfReader(io.BytesIO(data))
        pages = []
        for index, page in enumerate(reader.pages[:200], 1):
            try:
                pages.append((page.extract_text() or "").strip())
            except Exception:
                pages.append("")
        text = "\n\n".join(f"【第 {i} 页】\n{p}".strip() for i, p in enumerate(pages, 1) if p)
        if not text.strip():
            raise DocsError("这份 PDF 抽不出文字（可能是扫描件），先 OCR 或转成 docx")
        return _tidy(text)
    except DocsError:
        raise
    except Exception as exc:
        raise DocsError(f"PDF 读取失败：{exc}") from exc


def extract_document(data: bytes, filename: str = "") -> dict:
    """返回 {name, suffix, kind, chars, text, truncated, note}。"""
    name = str(filename or "未命名").strip() or "未命名"
    suffix = ("." + name.rsplit(".", 1)[-1].lower()) if "." in name else ""
    if not data:
        raise DocsError("文件是空的")
    if len(data) > MAX_BYTES:
        raise DocsError("文件超过 20MB，先精简一下再传")

    if suffix == ".docx":
        text, kind = _docx_text(data), "docx"
    elif suffix == ".pdf":
        text, kind = _pdf_text(data), "pdf"
    elif suffix in TEXT_SUFFIX:
        raw = _decode(data)
        text = _strip_html(raw) if suffix in HTML_SUFFIX else _tidy(raw)
        kind = "text"
    elif suffix in (".doc", ".wps", ".ppt", ".pptx", ".xls", ".xlsx"):
        raise DocsError(f"{suffix} 暂不支持，另存为 .docx / .txt / .csv 再传")
    else:
        # 后缀不认识就当纯文本试试，能解出可读内容就用
        raw = _decode(data)
        if raw.count("\ufffd") > len(raw) * 0.1:
            raise DocsError(f"不认识的格式（{suffix or '无后缀'}），支持 txt / md / docx / pdf / csv / json / srt")
        text, kind = _tidy(raw), "text"

    if not text:
        raise DocsError("没读到文字内容")
    truncated = len(text) > MAX_CHARS
    body = text[:MAX_CHARS]
    return {
        "name": name,
        "suffix": suffix,
        "kind": kind,
        "chars": len(text),
        "text": body,
        "truncated": truncated,
        "note": f"内容较长，只取前 {MAX_CHARS} 字" if truncated else "",
    }
