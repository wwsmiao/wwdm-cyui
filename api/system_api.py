"""系统状态、ComfyUI 连通性与设置接口。"""
from flask import Blueprint, jsonify, request

from api import services
from core.comfy import ComfyError

bp = Blueprint("system_api", __name__, url_prefix="/api")


@bp.get("/system/stats")
def system_stats():
    data = services()["monitor"].sample()
    # 提示词生成这类不落库的短任务也跟着返回，前端合成「生成进度」
    data["jobs"] = services()["tasks"].list_jobs()
    return jsonify(data)


@bp.get("/comfy/status")
def comfy_status():
    svc = services()
    try:
        data = {"online": True, **svc["comfy"].status()}
    except ComfyError as exc:
        return jsonify({"online": False, "error": str(exc)}), 503
    # 当前实例的能力：节点数 + 跑不起来的工作流（远程实例缺节点时看这里）
    try:
        from api.generate_api import _saved_params
        data["instance"] = svc["instance"].summary(svc["workflows"].all(), _saved_params(svc))
    except Exception:
        data["instance"] = {}
    return jsonify(data)


@bp.get("/manifest")
def project_manifest():
    """项目清单：本项目需要的 ComfyUI 版本、自定义节点与模型（含仓库 / 模型地址）。"""
    from core import manifest

    svc = services()
    data = manifest.build(svc["workflows"].all(), svc.get("instance"))
    return jsonify(data)


@bp.get("/about")
def about_info():
    """「关于和更新」页要用的本机路径：软件目录、ComfyUI 根目录、它的 Python。

    更新指令里要把路径写死给 AI 助手用，所以这里尽量按本机实际存在的文件猜，
    猜不到就给空字符串，前端会退回示例路径 + 「改成你的路径」占位。
    """
    import sys
    from pathlib import Path

    from config import BASE_DIR

    settings = services()["settings_store"].read()
    comfy_dir = str(settings.get("comfy_dir") or "").strip()
    if not comfy_dir:
        # 设置里没填就按实例自动探测（监听 8188 的进程工作目录），本机跑 ComfyUI 时基本都能拿到
        try:
            detected = services()["files"].root()
            comfy_dir = str(detected) if detected else ""
        except Exception:
            comfy_dir = ""
    comfy_python = ""
    if comfy_dir:
        base = Path(comfy_dir.rstrip("/\\"))
        parent = base.parent
        # 整合包的几种常见位置：包里自带 python312 / 官方便携版 python_embeded / 同级 python.exe
        for candidate in (parent / "python312" / "python.exe",
                          parent / "python.exe",
                          base / "python_embeded" / "python.exe",
                          parent / "python_embeded" / "python.exe"):
            if candidate.is_file():
                comfy_python = str(candidate)
                break
    return jsonify({
        "app_dir": str(BASE_DIR),
        "comfy_dir": comfy_dir,
        "comfy_python": comfy_python,
        # 软件自己的 Python（更新指令里连 pip install -r requirements.txt 用）
        "app_python": str(Path(sys.executable).resolve()) if sys.executable else "",
        "repo": "https://github.com/wwsmiao/wwdm-cyui",
        "comfy_version": "推荐 > 0.44.0",
    })


@bp.get("/settings")
def get_settings():
    settings = dict(services()["settings_store"].read())
    if settings.get("ai_api_key"):
        settings["ai_api_key"] = "******"
    return jsonify(settings)


@bp.post("/settings")
def update_settings():
    data = request.get_json(silent=True) or {}
    allowed = {"comfy_url", "comfy_dir", "client_id", "task_timeout", "poll_interval",
               "ai_api_url", "ai_api_key", "ai_model", "workflow_params",
               "prompt_workflow", "prompt_params"}
    # AI Agent 有自己的保存按钮，但设置页的总保存也带上，避免用户以为没存
    if isinstance(data.get("agent"), dict):
        try:
            services()["agent"].save(data["agent"])
        except Exception:
            pass
    changes = {k: v for k, v in data.items() if k in allowed}
    if changes.get("ai_api_key") == "******":
        changes.pop("ai_api_key")
    services()["settings_store"].update(
        lambda store: store.update(changes)
    )
    return jsonify({"ok": True, "updated": list(changes)})
