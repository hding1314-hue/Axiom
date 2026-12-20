#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: 2026 丁恒树 <https://github.com/hding1314-hue>
"Local Sculta worker: validates with FastMCP and keeps stdout as one JSON line."
import sys, os, json, asyncio, math
from pathlib import Path
sys.dont_write_bytecode = True
ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[2]
TOOLS = ROOT / "vendor" / "sculta-rattle" / "tools"
if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

def emit(obj):
    print(json.dumps(obj, ensure_ascii=True, allow_nan=False))

try:
    import sculta_mcp as sm
except Exception as exc:
    emit({"ok": False, "error": "Sculta 运行环境加载失败: " + str(exc)})
    raise SystemExit(1)

def jsonable(value):
    if hasattr(value, "model_dump"):
        value = value.model_dump(mode="json")
    elif hasattr(value, "__dataclass_fields__"):
        import dataclasses
        value = dataclasses.asdict(value)
    if isinstance(value, dict):
        return {str(k): jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [jsonable(v) for v in value]
    if isinstance(value, (str, bool, int)) or value is None:
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    return str(value)

async def run(request):
    name = str(request.get("tool") or "")
    args = request.get("args") or {}
    outdir = Path(request.get("outputDir") or "")
    if not outdir.is_absolute():
        raise ValueError("outputDir must be absolute")
    outdir.mkdir(parents=True, exist_ok=True)
    sm.OUTPUT = outdir
    tm = sm.server._tool_manager
    if tm.get_tool(name) is None:
        raise ValueError("未知 Sculta 工具: " + name)
    try:
        result = await tm.call_tool(name, args, convert_result=False)
    except Exception as exc:
        return {"ok": False, "error": "Sculta 参数或执行错误: " + str(exc)}
    if hasattr(result, "content") and hasattr(result, "isError"):
        messages = []
        images = 0
        for block in result.content:
            kind = getattr(block, "type", None)
            if kind == "text":
                text = getattr(block, "text", "")
                try: messages.append(json.loads(text))
                except Exception: messages.append(text)
            elif kind == "image":
                images += 1
        out = {"ok": not bool(getattr(result, "isError", False)), "kind": "content", "imageBlocks": images, "messages": messages}
        sc = getattr(result, "structuredContent", None)
        if sc not in (None, {}): out["structuredContent"] = jsonable(sc)
        if not out["ok"]: out["error"] = "Sculta 工具返回错误（详见 messages）"
        return out
    return {"ok": True, "result": jsonable(result)}

def main():
    try:
        req = json.loads(sys.stdin.read())
        res = asyncio.run(run(req))
    except Exception as exc:
        res = {"ok": False, "error": str(exc)}
    emit(res)
    if not res.get("ok"): raise SystemExit(1)

if __name__ == "__main__":
    main()
