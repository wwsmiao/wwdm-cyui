"""技能库接口：列表 / 详情 / 读细则 / 启用停用 / 从 GitHub 导入 / 删除。"""
from flask import Blueprint, jsonify, request

from api import services
from core.skills import SkillError

bp = Blueprint("skills_api", __name__, url_prefix="/api")


def _lib():
    return services()["skills"]


@bp.get("/skills")
def list_skills():
    lib = _lib()
    rows = lib.list()
    return jsonify({
        "skills": rows,
        **lib.brief(),
    })


@bp.get("/skills/<path:skill_id>")
def skill_detail(skill_id):
    try:
        return jsonify(_lib().detail(skill_id))
    except SkillError as exc:
        return jsonify({"error": str(exc)}), 404


@bp.get("/skills/<path:skill_id>/file")
def skill_file(skill_id):
    rel = request.args.get("path") or ""
    try:
        return jsonify(_lib().read_file(skill_id, rel))
    except SkillError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.post("/skills/import")
def import_skills():
    data = request.get_json(silent=True) or {}
    url = str(data.get("url") or "").strip()
    try:
        return jsonify(_lib().install(url))
    except SkillError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.post("/skills/local")
def save_local_skill():
    """Agent 按用户需求写一个技能包：SKILL.md + references/ 等文本。"""
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(_lib().save_local(data))
    except SkillError as exc:
        return jsonify({"error": str(exc)}), 400


@bp.post("/skills/<path:skill_id>/enable")
def toggle_skill(skill_id):
    data = request.get_json(silent=True) or {}
    enabled = data.get("enabled")
    try:
        return jsonify(_lib().set_enabled(skill_id, bool(enabled)))
    except SkillError as exc:
        return jsonify({"error": str(exc)}), 404


@bp.delete("/skills/<path:skill_id>")
def delete_skill(skill_id):
    """删技能。默认先备份（data/skills_backup/），?backup=0 才彻底删。"""
    raw = request.args.get("backup")
    backup = True if raw is None else str(raw).lower() not in ("0", "false", "no")
    try:
        return jsonify(_lib().remove(skill_id, backup=backup))
    except SkillError as exc:
        return jsonify({"error": str(exc)}), 404
