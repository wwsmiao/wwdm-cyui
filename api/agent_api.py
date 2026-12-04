"""AI Agent 接口：配置、模型列表、对话、连通性测试。"""
from flask import Blueprint, jsonify, request

from api import services
from core.agent import AgentError
from core.docs import DocsError, MAX_BYTES, extract_document

bp = Blueprint("agent_api", __name__, url_prefix="/api/agent")

OVERRIDE_KEYS = ("base_url", "api_key", "model", "proxy")


def _svc():
    return services()["agent"]


def _override(data: dict) -> dict:
    """允许「还没保存就先试」：只取接口地址 / Key / 模型三项。"""
    return {key: data[key] for key in OVERRIDE_KEYS if isinstance(data.get(key), str)}


@bp.get("/config")
def get_config():
    return jsonify(_svc().config())


@bp.post("/config")
def save_config():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(_svc().save(data))
    except AgentError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.get("/models")
def list_models():
    try:
        return jsonify({"models": _svc().models()})
    except AgentError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.post("/models")
def list_models_with_override():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify({"models": _svc().models(_override(data))})
    except AgentError as exc:
        return jsonify({"error": str(exc)}), 400


def _project_id(raw: str = "") -> str:
    """没显式传就用当前活动项目：会话是按项目分的。"""
    if raw:
        return raw
    try:
        return services()["projects"].active()["id"]
    except Exception:
        return ""


def _sessions():
    return services()["sessions"]


# ---------- 多会话 ----------
@bp.get("/sessions")
def list_sessions():
    return jsonify(_sessions().list(_project_id(request.args.get("project_id") or "")))


@bp.post("/sessions")
def create_session():
    data = request.get_json(silent=True) or {}
    pid = _project_id(data.get("project_id") or "")
    try:
        return jsonify(_sessions().create(pid, data.get("title") or ""))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.get("/sessions/<session_id>")
def get_session(session_id):
    return jsonify(_sessions().get(_project_id(request.args.get("project_id") or ""), session_id))


@bp.post("/sessions/<session_id>/messages")
def save_session_messages(session_id):
    data = request.get_json(silent=True) or {}
    pid = _project_id(data.get("project_id") or "")
    return jsonify(_sessions().save_messages(pid, session_id, data.get("messages") or []))


@bp.post("/sessions/<session_id>/active")
def activate_session(session_id):
    data = request.get_json(silent=True) or {}
    pid = _project_id(data.get("project_id") or "")
    return jsonify(_sessions().set_active(pid, session_id))


@bp.patch("/sessions/<session_id>")
def rename_session(session_id):
    data = request.get_json(silent=True) or {}
    return jsonify(_sessions().rename(session_id, data.get("title") or ""))


@bp.post("/sessions/delete")
def delete_sessions():
    data = request.get_json(silent=True) or {}
    ids = data.get("ids") or []
    return jsonify(_sessions().delete(ids))


@bp.get("/history")
def get_history():
    """老接口：返回当前项目「当前会话」的消息，保持兼容。"""
    return jsonify(_sessions().get(_project_id(request.args.get("project_id") or "")))


@bp.post("/history")
def save_history():
    data = request.get_json(silent=True) or {}
    pid = _project_id(data.get("project_id") or "")
    sessions = _sessions()
    session_id = str(data.get("session_id") or "")
    if not session_id:
        session_id = sessions.list(pid).get("active_id") or ""
    return jsonify(sessions.save_messages(pid, session_id, data.get("messages") or []))


@bp.delete("/history")
def clear_history():
    """老接口：清空当前会话的消息（会话本身保留，方便历史里还能看到标题）。"""
    data = request.get_json(silent=True) or {}
    pid = _project_id(data.get("project_id") or "")
    sessions = _sessions()
    session_id = str(data.get("session_id") or "") or (sessions.list(pid).get("active_id") or "")
    return jsonify(sessions.save_messages(pid, session_id, []))


@bp.post("/extract")
def extract():
    """把上传的文档抽成纯文本（txt / md / docx / pdf / csv / json…），前端拼进对话。"""
    upload = request.files.get("file")
    if upload is None:
        return jsonify({"error": "没有收到文件"}), 400
    data = upload.read(MAX_BYTES + 1)
    try:
        return jsonify(extract_document(data, upload.filename or ""))
    except DocsError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.post("/chat")
def chat():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(_svc().chat(data.get("messages"), _override(data), data.get("tools")))
    except AgentError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.post("/test")
def test_connection():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(_svc().test(_override(data)))
    except AgentError as exc:
        return jsonify({"error": str(exc)}), 400
