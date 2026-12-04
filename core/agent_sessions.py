"""AI 对话会话：每个项目可以有多条对话，各自有标题、消息和更新时间。

以前只有一份 agent_history.json（一个项目一条对话），刷新能恢复但没法并存多条。
现在按项目分：
  data/agent_sessions.json = {"active": {项目id: 会话id}, "sessions": [ {...} ]}

兼容旧数据：第一次访问某个项目、而它还没有任何会话时，把老的
agent_history.json 里的消息迁进来，变成一个「历史对话」。
"""
import time
import uuid

from config import DATA_DIR
from core.store import JsonStore

MAX_SESSIONS = 60        # 单个项目最多留多少条对话，防止无限增长
MAX_MESSAGES = 20        # 每条对话只留最近 20 条
MAX_CHARS = 20000        # 单条消息最多 2 万字（附件全文不入库）
TITLE_CHARS = 24


def _now() -> float:
    return time.time()


def _clean(messages) -> list:
    cleaned = []
    for item in (messages or [])[-MAX_MESSAGES:]:
        if not isinstance(item, dict):
            continue
        role = str(item.get("role") or "")
        content = item.get("content")
        if role not in ("user", "assistant") or not isinstance(content, str):
            continue
        text = content.strip()
        if not text:
            continue
        cleaned.append({"role": role, "content": text[:MAX_CHARS]})
    return cleaned


def _plain(content) -> str:
    """从消息内容里取纯文本（用于生成标题 / 预览）。"""
    if isinstance(content, str):
        text = content
    elif isinstance(content, list):
        text = " ".join(
            str(part.get("text") or "") for part in content
            if isinstance(part, dict) and part.get("type") == "text"
        )
    else:
        text = ""
    # 附件正文太长，标题只看正文第一行
    head = text.split("【附件：", 1)[0]
    return " ".join(head.split())[:TITLE_CHARS]


def _auto_title(messages) -> str:
    for item in messages or []:
        if item.get("role") == "user":
            text = _plain(item.get("content"))
            if text:
                return text
    return "新对话"


class AgentSessions:
    def __init__(self, path=None, legacy_path=None):
        self.store = JsonStore(path or (DATA_DIR / "agent_sessions.json"),
                               {"sessions": [], "active": {}})
        self.legacy_path = legacy_path or (DATA_DIR / "agent_history.json")

    # ---------- 内部 ----------
    def _all(self) -> list:
        rows = self.store.read().get("sessions") or []
        return [row for row in rows if isinstance(row, dict) and row.get("id")]

    @staticmethod
    def _brief(row: dict) -> dict:
        messages = row.get("messages") or []
        last = next((m for m in reversed(messages) if m.get("role") == "assistant"), None) \
            or (messages[-1] if messages else None)
        return {
            "id": row.get("id"),
            "title": row.get("title") or "新对话",
            "project_id": row.get("project_id") or "",
            "count": len(messages),
            "preview": _plain(last.get("content")) if last else "",
            "created_at": float(row.get("created_at") or 0),
            "updated_at": float(row.get("updated_at") or 0),
        }

    def _migrate_legacy(self, project_id: str) -> None:
        """老的单条历史 → 一条会话（全局只迁一次，别把老对话抄进以后新建的每个项目）。"""
        if not project_id:
            return
        if self.store.read().get("legacy_migrated"):
            return
        try:
            import json
            raw = json.loads(self.legacy_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            raw = {}
        messages = _clean(raw.get("messages") or [])
        stamp = float(raw.get("updated_at") or _now())
        session = {
            "id": f"c_{uuid.uuid4().hex[:10]}",
            "project_id": project_id,
            "title": _auto_title(messages),
            "messages": messages,
            "created_at": stamp,
            "updated_at": stamp,
        } if messages else None

        def edit(db):
            if db.get("legacy_migrated"):
                return
            db["legacy_migrated"] = True
            if session:
                db.setdefault("sessions", []).append(session)
                db.setdefault("active", {}).setdefault(project_id, session["id"])

        self.store.update(edit)

    # ---------- 查询 ----------
    def list(self, project_id: str) -> dict:
        if not project_id:
            return {"sessions": [], "active_id": ""}
        self._migrate_legacy(project_id)
        rows = [row for row in self._all() if row.get("project_id") == project_id]
        rows.sort(key=lambda row: float(row.get("updated_at") or 0), reverse=True)
        active = (self.store.read().get("active") or {}).get(project_id) or ""
        if not any(row["id"] == active for row in rows):
            active = rows[0]["id"] if rows else ""
        return {"sessions": [self._brief(row) for row in rows], "active_id": active}

    def get(self, project_id: str, session_id: str = "") -> dict:
        self._migrate_legacy(project_id)
        rows = [row for row in self._all() if row.get("project_id") == project_id]
        target = next((row for row in rows if row.get("id") == session_id), None)
        if target is None:
            active = (self.store.read().get("active") or {}).get(project_id) or ""
            target = next((row for row in rows if row.get("id") == active), None) or (rows[0] if rows else None)
        if target is None:
            return {"id": "", "title": "", "messages": [], "updated_at": 0}
        return {
            "id": target.get("id"),
            "title": target.get("title") or "新对话",
            "project_id": target.get("project_id") or "",
            "messages": target.get("messages") or [],
            "created_at": float(target.get("created_at") or 0),
            "updated_at": float(target.get("updated_at") or 0),
        }

    # ---------- 写入 ----------
    def create(self, project_id: str, title: str = "") -> dict:
        if not project_id:
            raise ValueError("缺少项目 id")
        rows = [row for row in self._all() if row.get("project_id") == project_id]
        # 已经有一条空对话就直接复用，别点两下建两条空壳
        empty = next((row for row in rows if not (row.get("messages") or [])), None)
        if empty:
            self._set_active(project_id, empty["id"])
            return self.get(project_id, empty["id"])
        stamp = _now()
        session = {
            "id": f"c_{uuid.uuid4().hex[:10]}",
            "project_id": project_id,
            "title": (title or "新对话")[:40],
            "messages": [],
            "created_at": stamp,
            "updated_at": stamp,
        }

        def edit(db):
            db.setdefault("sessions", []).append(session)
            db.setdefault("active", {})[project_id] = session["id"]
            # 超量时按更新时间丢掉最老的（当前这条一定保留）
            rows = [row for row in db["sessions"] if row.get("project_id") == project_id]
            if len(rows) > MAX_SESSIONS:
                rows.sort(key=lambda row: float(row.get("updated_at") or 0))
                drop = {row["id"] for row in rows[:len(rows) - MAX_SESSIONS]
                        if row["id"] != session["id"]}
                db["sessions"] = [row for row in db["sessions"] if row.get("id") not in drop]

        self.store.update(edit)
        return self.get(project_id, session["id"])

    def save_messages(self, project_id: str, session_id: str, messages) -> dict:
        cleaned = _clean(messages)
        stamp = _now()
        target = {"id": session_id}

        def edit(db):
            rows = db.setdefault("sessions", [])
            row = next((item for item in rows if item.get("id") == session_id), None)
            if row is None:
                row = {
                    "id": session_id or f"c_{uuid.uuid4().hex[:10]}",
                    "project_id": project_id,
                    "title": "",
                    "messages": [],
                    "created_at": stamp,
                }
                rows.append(row)
                target["id"] = row["id"]
            row["messages"] = cleaned
            row["project_id"] = row.get("project_id") or project_id
            row["updated_at"] = stamp
            if not str(row.get("title") or "").strip() or row["title"] == "新对话":
                row["title"] = _auto_title(cleaned) or "新对话"
            db.setdefault("active", {})[project_id] = row["id"]

        self.store.update(edit)
        return self.get(project_id, target["id"])

    def rename(self, session_id: str, title: str) -> dict:
        name = " ".join(str(title or "").split())[:40] or "新对话"

        def edit(db):
            for row in db.setdefault("sessions", []):
                if row.get("id") == session_id:
                    row["title"] = name
                    row["updated_at"] = _now()

        self.store.update(edit)
        return {"id": session_id, "title": name}

    def delete(self, session_ids) -> dict:
        ids = {str(item) for item in (session_ids or []) if item}
        if not ids:
            return {"deleted": 0, "sessions": []}

        def edit(db):
            db["sessions"] = [row for row in db.get("sessions") or [] if row.get("id") not in ids]
            active = db.setdefault("active", {})
            for project_id, session_id in list(active.items()):
                if session_id in ids:
                    rest = [row for row in db["sessions"] if row.get("project_id") == project_id]
                    rest.sort(key=lambda row: float(row.get("updated_at") or 0), reverse=True)
                    if rest:
                        active[project_id] = rest[0]["id"]
                    else:
                        active.pop(project_id, None)

        self.store.update(edit)
        return {"deleted": len(ids)}

    def _set_active(self, project_id: str, session_id: str) -> None:
        def edit(db):
            db.setdefault("active", {})[project_id] = session_id

        self.store.update(edit)

    def set_active(self, project_id: str, session_id: str) -> dict:
        self._set_active(project_id, session_id)
        return self.get(project_id, session_id)
