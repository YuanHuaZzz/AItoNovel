#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AItoNovel 本地服务（零外部依赖，仅使用 Python 3 标准库）
功能：
1. 托管 static/ 目录下的前端网页
2. /api/parse-file：解析上传的 .txt / .md / .docx 文件（支持 UTF-8/GBK/GB18030）
3. /api/llm-proxy：转发 Tab2 读者审稿的 OpenAI 兼容 / DeepSeek / Gemini API 请求，解决浏览器跨域问题，不在服务端保存任何 API Key
"""

import io
import json
import os
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
import xml.etree.ElementTree as ET
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if getattr(sys, "frozen", False):
    # PyInstaller 打包运行：static 在解包目录，history 持久化保存在 .exe 同级目录
    RESOURCE_DIR = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    BASE_DIR = Path(sys.executable).resolve().parent
else:
    BASE_DIR = Path(__file__).resolve().parent
    RESOURCE_DIR = BASE_DIR

STATIC_DIR = RESOURCE_DIR / "static"
HISTORY_DIR = BASE_DIR / "history"
HISTORY_INDEX = HISTORY_DIR / "index.json"
DEFAULT_PORT = 8765
MAX_HISTORY_ITEMS = 30
HISTORY_LOCK = threading.Lock()


def _load_history_index() -> list[dict]:
    if not HISTORY_INDEX.exists():
        return []
    try:
        data = json.loads(HISTORY_INDEX.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _save_history_index(items: list[dict]):
    HISTORY_DIR.mkdir(parents=True, exist_ok=True)
    HISTORY_INDEX.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")


def list_history() -> list[dict]:
    with HISTORY_LOCK:
        return _load_history_index()


def get_history_detail(record_id: str) -> dict | None:
    if not re.fullmatch(r"[a-zA-Z0-9_-]{4,64}", record_id or ""):
        return None
    p = HISTORY_DIR / f"{record_id}.json"
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:
        return None


def upsert_history(payload: dict) -> dict:
    with HISTORY_LOCK:
        HISTORY_DIR.mkdir(parents=True, exist_ok=True)
        rec_id = (payload.get("id") or "").strip()
        if not re.fullmatch(r"[a-zA-Z0-9_-]{4,64}", rec_id):
            rec_id = f"rec_{int(time.time() * 1000)}"

        now_str = time.strftime("%Y-%m-%d %H:%M:%S")
        meta = {
            "id": rec_id,
            "filename": (payload.get("filename") or "未命名稿件")[:120],
            "savedAt": now_str,
            "charCount": int(payload.get("charCount") or 0),
            "chapterCount": int(payload.get("chapterCount") or 0),
            "overallScore": payload.get("overallScore"),
            "verdictLabel": payload.get("verdictLabel") or "",
            "modelProb": payload.get("modelProb"),
            "reviewCount": int(payload.get("reviewCount") or 0),
        }
        detail = {
            **meta,
            "text": payload.get("text") or "",
            "reviews": payload.get("reviews") or [],
            "editorChat": payload.get("editorChat") or None,
            "editorDocs": payload.get("editorDocs") or None,
        }
        (HISTORY_DIR / f"{rec_id}.json").write_text(
            json.dumps(detail, ensure_ascii=False), encoding="utf-8"
        )

        index = [it for it in _load_history_index() if it.get("id") != rec_id]
        index.insert(0, meta)
        # 超过上限自动清理最旧记录
        if len(index) > MAX_HISTORY_ITEMS:
            removed = index[MAX_HISTORY_ITEMS:]
            index = index[:MAX_HISTORY_ITEMS]
            for old in removed:
                old_p = HISTORY_DIR / f"{old.get('id', '')}.json"
                if old_p.exists():
                    try:
                        old_p.unlink()
                    except Exception:
                        pass
        _save_history_index(index)
        return meta


def delete_history(record_id: str | None = None):
    with HISTORY_LOCK:
        if not record_id:
            if HISTORY_DIR.exists():
                for f in HISTORY_DIR.glob("*.json"):
                    try:
                        f.unlink()
                    except Exception:
                        pass
            return
        if not re.fullmatch(r"[a-zA-Z0-9_-]{4,64}", record_id):
            return
        index = [it for it in _load_history_index() if it.get("id") != record_id]
        _save_history_index(index)
        p = HISTORY_DIR / f"{record_id}.json"
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass


def strip_markdown_to_plain(text: str) -> str:
    """将 Markdown 正文转为干净的阅读态纯文本（遵循 CommonMark 规则清理粗斜体/引用/分隔线，保留 # 章节标题）"""
    def _clean_inline(s: str) -> str:
        # 1. 粗斜体 ***...*** / ___...___
        s = re.sub(r"\*\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*\*", r"\1", s)
        s = re.sub(r"___([^\s_](?:[^_\n]*?[^\s_])?)___", r"\1", s)
        # 2. 粗体 **...** / __...__
        s = re.sub(r"\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*", r"\1", s)
        s = re.sub(r"__([^\s_](?:[^_\n]*?[^\s_])?)__", r"\1", s)
        # 3. 斜体 *...*（首尾不能紧贴空白，避免误伤 3 * 5）
        s = re.sub(r"\*([^\s*](?:[^*\n]*?[^\s*])?)\*", r"\1", s)
        # 4. 删除线 / 行内代码 / 链接 / 转义符
        s = re.sub(r"~~(.+?)~~", r"\1", s)
        s = re.sub(r"`([^`]+)`", r"\1", s)
        s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
        s = re.sub(r"\\([\\`*_{}\[\]()#+\-.!>~])", r"\1", s)
        return s

    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    out = []
    for ln in lines:
        s = ln.strip()
        if re.fullmatch(r"[-*_]{3,}", s):
            continue
        m_head = re.match(r"^(#{1,3}\s+)(.+)$", s)
        if m_head:
            out.append(m_head.group(1) + _clean_inline(m_head.group(2)).strip())
            continue
        s = re.sub(r"^(?:>\s*)+", "", s)
        out.append(_clean_inline(s))
    return "\n".join(out)


def decode_text_bytes(raw: bytes) -> str:
    """自动识别常见中文文本编码"""
    for enc in ("utf-8-sig", "utf-8", "gb18030", "gbk", "utf-16"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def extract_docx_text(raw: bytes) -> str:
    """纯标准库解析 .docx 文件正文"""
    with zipfile.ZipFile(io.BytesIO(raw)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("无效的 .docx 文件：缺少 word/document.xml")
        xml_bytes = zf.read("word/document.xml")

    root = ET.fromstring(xml_bytes)
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    paragraphs = []
    for p in root.findall(".//w:body/w:p", ns):
        parts = []
        for elem in p.iter():
            tag = elem.tag.split("}")[-1] if "}" in elem.tag else elem.tag
            if tag == "t" and elem.text:
                parts.append(elem.text)
            elif tag == "tab":
                parts.append("\t")
            elif tag in ("br", "cr"):
                parts.append("\n")
        line = "".join(parts).strip()
        if line:
            paragraphs.append(line)
    return "\n\n".join(paragraphs)


def call_llm_provider(payload: dict) -> dict:
    """转发 LLM 请求（兼容 OpenAI / DeepSeek / Gemini）"""
    provider = (payload.get("provider") or "openai").lower()
    api_key = (payload.get("apiKey") or "").strip()
    base_url = (payload.get("baseUrl") or "").strip().rstrip("/")
    model = (payload.get("model") or "").strip()
    system_prompt = payload.get("systemPrompt") or ""
    user_prompt = payload.get("userPrompt") or ""
    raw_messages = payload.get("messages")
    temperature = payload.get("temperature", 0.7)

    if not api_key:
        raise ValueError("请先填写 API Key")
    if not model:
        raise ValueError("请先填写或选择模型名称")

    # 统一构造多轮对话消息列表（兼容单轮 userPrompt 与多轮 messages）
    chat_messages = []
    if isinstance(raw_messages, list) and raw_messages:
        for m in raw_messages:
            if not isinstance(m, dict):
                continue
            role = (m.get("role") or "user").strip().lower()
            content = str(m.get("content") or "")
            if role in ("user", "assistant") and content.strip():
                chat_messages.append({"role": role, "content": content})
    if not chat_messages:
        chat_messages = [{"role": "user", "content": user_prompt}]

    if provider == "gemini":
        endpoint_base = base_url or "https://generativelanguage.googleapis.com"
        gemini_contents = [
            {
                "role": "model" if m["role"] == "assistant" else "user",
                "parts": [{"text": m["content"]}],
            }
            for m in chat_messages
        ]
        body = {
            "systemInstruction": {
                "parts": [{"text": system_prompt}]
            },
            "contents": gemini_contents,
            "generationConfig": {
                "temperature": temperature
            }
        }
        headers = {
            "Content-Type": "application/json",
            "Accept": "text/event-stream, application/json",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        }
        raw_gemini = json.dumps(body, ensure_ascii=False).encode("utf-8")
        # 优先走 SSE 流式接口防止 Cloudflare 120s 524 超时，不支持时回退普通 generateContent
        stream_url = f"{endpoint_base}/v1beta/models/{model}:streamGenerateContent?alt=sse&key={api_key}"
        fallback_url = f"{endpoint_base}/v1beta/models/{model}:generateContent?key={api_key}"
        text_chunks = []
        try:
            req = urllib.request.Request(stream_url, data=raw_gemini, headers=headers, method="POST")
            with urllib.request.urlopen(req, timeout=300) as resp:
                ctype = (resp.headers.get("Content-Type") or "").lower()
                if "text/event-stream" in ctype:
                    for raw_line in resp:
                        line = raw_line.decode("utf-8", errors="replace").strip()
                        if not line or not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if not data_str or data_str == "[DONE]":
                            continue
                        try:
                            evt = json.loads(data_str)
                        except Exception:
                            continue
                        for cand in evt.get("candidates") or []:
                            for p in (cand.get("content") or {}).get("parts") or []:
                                if p.get("text"):
                                    text_chunks.append(p["text"])
                else:
                    data = json.loads(resp.read().decode("utf-8", errors="replace"))
                    items = data if isinstance(data, list) else [data]
                    for it in items:
                        for cand in it.get("candidates") or []:
                            for p in (cand.get("content") or {}).get("parts") or []:
                                if p.get("text"):
                                    text_chunks.append(p["text"])
            if text_chunks:
                return {"content": "".join(text_chunks).strip(), "model": model}
        except urllib.error.HTTPError as exc:
            if exc.code not in (400, 404, 405):
                raise

        req = urllib.request.Request(fallback_url, data=raw_gemini, headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=300) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        candidates = data.get("candidates") or []
        if not candidates:
            raise RuntimeError(f"Gemini 未返回有效内容：{json.dumps(data, ensure_ascii=False)[:300]}")
        parts = candidates[0].get("content", {}).get("parts", [])
        text = "".join(p.get("text", "") for p in parts)
        return {"content": text, "model": model}

    # OpenAI / DeepSeek / OpenAI-compatible 中转站
    if not base_url:
        if provider == "deepseek":
            base_url = "https://api.deepseek.com/v1"
        else:
            base_url = "https://api.openai.com/v1"

    if base_url.endswith("/chat/completions"):
        candidate_urls = [base_url]
    elif re.search(r"/v\d+$", base_url):
        candidate_urls = [f"{base_url}/chat/completions"]
    else:
        # 兼容只填根域名（如 https://apikey.casa）的中转站：优先 /v1/chat/completions，404 自动回退 /chat/completions
        candidate_urls = [f"{base_url}/v1/chat/completions", f"{base_url}/chat/completions"]

    body = {
        "model": model,
        "messages": (
            ([{"role": "system", "content": system_prompt}] if system_prompt else [])
            + chat_messages
        ),
        "temperature": temperature,
        "stream": True,
    }
    headers = {
        "Content-Type": "application/json",
        "Accept": "text/event-stream, application/json",
        "Authorization": f"Bearer {api_key}",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    }
    raw_payload = json.dumps(body, ensure_ascii=False).encode("utf-8")

    content_chunks = []
    resolved_model = model
    last_err = None
    succeeded = False

    for idx, url in enumerate(candidate_urls):
        req = urllib.request.Request(url, data=raw_payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=300) as resp:
                ctype = (resp.headers.get("Content-Type") or "").lower()
                if "text/event-stream" in ctype:
                    for raw_line in resp:
                        line = raw_line.decode("utf-8", errors="replace").strip()
                        if not line or not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if data_str == "[DONE]":
                            break
                        try:
                            evt = json.loads(data_str)
                        except Exception:
                            continue
                        if evt.get("model"):
                            resolved_model = evt["model"]
                        choices = evt.get("choices") or []
                        if choices:
                            delta = choices[0].get("delta") or {}
                            if delta.get("content"):
                                content_chunks.append(delta["content"])
                            elif (choices[0].get("message") or {}).get("content"):
                                content_chunks.append(choices[0]["message"]["content"])
                else:
                    raw_text = resp.read().decode("utf-8", errors="replace")
                    # 兼容部分中转站返回 SSE 文本但 Content-Type 没标 text/event-stream 的情况
                    if "data:" in raw_text[:200]:
                        for line in raw_text.splitlines():
                            line = line.strip()
                            if not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if data_str == "[DONE]":
                                break
                            try:
                                evt = json.loads(data_str)
                                choices = evt.get("choices") or []
                                if choices:
                                    delta = choices[0].get("delta") or {}
                                    if delta.get("content"):
                                        content_chunks.append(delta["content"])
                            except Exception:
                                continue
                    else:
                        data = json.loads(raw_text)
                        resolved_model = data.get("model", model)
                        choices = data.get("choices") or []
                        if not choices:
                            raise RuntimeError(f"接口未返回有效内容：{raw_text[:300]}")
                        content_chunks.append(choices[0].get("message", {}).get("content", ""))
            succeeded = True
            break
        except urllib.error.HTTPError as exc:
            last_err = exc
            if exc.code == 404 and idx + 1 < len(candidate_urls):
                continue
            raise

    if not succeeded and last_err is not None:
        raise last_err
    final_content = "".join(content_chunks).strip()
    if not final_content:
        raise RuntimeError("上游接口未返回有效正文内容，请检查模型名称或单次字数是否超限")
    return {"content": final_content, "model": resolved_model}


class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC_DIR), **kwargs)

    def log_message(self, format, *args):
        # 简洁日志
        sys.stdout.write(f"[AItoNovel] {self.address_string()} - {format % args}\n")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        super().end_headers()

    def _send_json(self, status: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        if self.path == "/api/health":
            return self._send_json(200, {"ok": True, "version": "1.1.0"})
        if self.path == "/api/history":
            return self._send_json(200, {"ok": True, "items": list_history()})
        if self.path.startswith("/api/history/"):
            rec_id = self.path[len("/api/history/"):].split("?", 1)[0]
            detail = get_history_detail(rec_id)
            if detail:
                return self._send_json(200, {"ok": True, "item": detail})
            return self._send_json(404, {"ok": False, "error": "历史记录不存在"})
        return super().do_GET()

    def do_DELETE(self):
        if self.path == "/api/history":
            delete_history(None)
            return self._send_json(200, {"ok": True})
        if self.path.startswith("/api/history/"):
            rec_id = self.path[len("/api/history/"):].split("?", 1)[0]
            delete_history(rec_id)
            return self._send_json(200, {"ok": True})
        return self._send_json(404, {"ok": False, "error": "未知接口"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length > 30 * 1024 * 1024:  # 30MB 限制
            return self._send_json(413, {"ok": False, "error": "文件过大（最大支持 30MB）"})
        raw_body = self.rfile.read(length) if length > 0 else b""

        if self.path == "/api/parse-file":
            filename = urllib.parse.unquote(self.headers.get("X-Filename", "novel.txt"))
            ext = Path(filename).suffix.lower()
            try:
                if ext == ".docx":
                    text = extract_docx_text(raw_body)
                elif ext in (".md", ".markdown"):
                    text = strip_markdown_to_plain(decode_text_bytes(raw_body))
                elif ext in (".txt", ""):
                    text = decode_text_bytes(raw_body)
                else:
                    return self._send_json(400, {"ok": False, "error": f"暂不支持 {ext} 格式，请上传 .txt / .docx / .md"})
                return self._send_json(200, {"ok": True, "filename": filename, "text": text})
            except Exception as exc:
                return self._send_json(400, {"ok": False, "error": f"文件解析失败：{exc}"})

        if self.path == "/api/history":
            try:
                payload = json.loads(raw_body.decode("utf-8"))
                meta = upsert_history(payload)
                return self._send_json(200, {"ok": True, "item": meta})
            except Exception as exc:
                return self._send_json(400, {"ok": False, "error": f"保存历史记录失败：{exc}"})

        if self.path == "/api/llm-proxy":
            try:
                payload = json.loads(raw_body.decode("utf-8"))
                result = call_llm_provider(payload)
                return self._send_json(200, {"ok": True, **result})
            except urllib.error.HTTPError as exc:
                err_body = ""
                try:
                    err_body = exc.read().decode("utf-8", errors="replace")[:500]
                except Exception:
                    pass
                if exc.code in (524, 504):
                    msg = (
                        f"中转站响应超时（HTTP {exc.code}）：上游模型思考或等待首包超过 120 秒被网关断开。"
                        "建议减少单次选择的章节数（如每次 1~3 章）或切换响应更快的模型后重试。"
                    )
                else:
                    msg = f"上游 API 返回 HTTP {exc.code}：{err_body or exc.reason}"
                return self._send_json(502, {"ok": False, "error": msg})
            except urllib.error.URLError as exc:
                return self._send_json(502, {"ok": False, "error": f"无法连接 API 地址：{exc.reason}"})
            except Exception as exc:
                return self._send_json(400, {"ok": False, "error": str(exc)})

        return self._send_json(404, {"ok": False, "error": "未知接口"})


def find_available_port(start_port: int = DEFAULT_PORT) -> int:
    for port in range(start_port, start_port + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise RuntimeError("未找到可用本地端口")


def start_server_in_background(start_port: int = DEFAULT_PORT):
    """在后台守护线程启动本地 HTTP 服务，供桌面客户端窗口调用"""
    port = find_available_port(start_port)
    server = ThreadingHTTPServer(("127.0.0.1", port), AppHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def main():
    no_browser = "--no-browser" in sys.argv
    port = DEFAULT_PORT
    for arg in sys.argv[1:]:
        if arg.startswith("--port="):
            port = int(arg.split("=", 1)[1])
    port = find_available_port(port)

    server = ThreadingHTTPServer(("127.0.0.1", port), AppHandler)
    url = f"http://127.0.0.1:{port}"
    print("=" * 56)
    print("  网文 AI 味体检 + 读者视角审稿 工具已启动")
    print(f"  访问地址：{url}")
    print("  按 Ctrl+C 或直接关闭此窗口即可退出")
    print("=" * 56)

    if not no_browser:
        def _open():
            time.sleep(0.5)
            webbrowser.open(url)
        threading.Thread(target=_open, daemon=True).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[AItoNovel] 正在关闭服务...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
