"""本地验证已构建的 ZCode 产物；只写独立临时库，不使用 /data 或正式库。"""
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

STAGE = Path(__file__).resolve().parents[1] / "build/zcode-site"

def test_stage(scratch):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    env = {**os.environ, "DATA_DIR": str(scratch), "PORT": str(port), "NODE_ENV": "production"}

    def request(path, method="GET", payload=None, cookie=None, key=None):
        headers = {}
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode()
        if cookie:
            headers["Cookie"] = cookie
        if key:
            headers["Idempotency-Key"] = key
        req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=10) as res:
                return res.status, res.headers, res.read()
        except urllib.error.HTTPError as err:
            return err.code, err.headers, err.read()

    def start(label):
        log = scratch / f"{label}.log"
        with log.open("w") as output:
            proc = subprocess.Popen(["sh", "run.sh"], cwd=STAGE, env=env, stdout=output, stderr=subprocess.STDOUT)
        try:
            for _ in range(180):
                if proc.poll() is not None:
                    break
                try:
                    if request("/api/health")[0] == 200:
                        print(label, "healthy", flush=True)
                        return proc
                except (OSError, urllib.error.URLError):
                    pass
                time.sleep(0.3)
            raise RuntimeError(f"{label} failed: {log.read_text()[-3000:]}")
        except BaseException:
            stop(proc)
            raise

    def stop(proc):
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()

    proc = start("fresh")
    try:
        code, _, body = request("/")
        assert code == 200 and "秋枫若葵" in body.decode()
        script = re.search(r'src="([^"]+\.js)"', body.decode())[1]
        assert request("/" + script.lstrip("./"))[0] == 200
        code, _, body = request("/api/game/chapters")
        assert code == 200
        chapters = json.loads(body)
        assert len(chapters) >= 6
        code, _, body = request("/api/game/skills")
        assert code == 200 and len(json.loads(body)) >= 3
        code, headers, body = request("/api/game/session", "POST", {})
        assert code == 200
        cookie = headers["Set-Cookie"]
        assert "HttpOnly" in cookie and "Secure" in cookie
        cookie = cookie.split(";")[0]
        guest = json.loads(body)["guestId"]
        assert request("/api/game/dev/outbox", cookie=cookie)[0] == 404
        for route in ["/auth/code", "/auth/register", "/auth/login", "/session/bind", "/auth/password-reset/request"]:
            code, _, _ = request("/api/game" + route, "POST", {})
            assert code == 403, (route, code)
        assert request("/api/game/me/profile", cookie=cookie)[0] == 200
        chapter = next(x for x in chapters if x["title"] == "无声之城")
        code, _, body = request("/api/game/me/advance", "POST", {
            "chapterId": chapter["id"], "chapterVersion": chapter["version"],
            "nodeId": "open-panorama", "action": {"type": "continue"}
        }, cookie, "smoke-advance-1")
        assert code == 200, (code, body)
        assert json.loads(body)["state"]["nodeId"] == "open-street"
        code, _, body = request("/api/game/me/saves/1", "PUT", {"name": "ZCode smoke"}, cookie, "smoke-save-1")
        assert code == 200, (code, body)
        print("真实剧情推进、存档、游客权限验证通过", flush=True)
    finally:
        stop(proc)

    proc = start("restart")
    try:
        code, _, body = request("/api/game/session", "POST", {}, cookie)
        assert code == 200 and json.loads(body)["guestId"] == guest
        code, _, body = request("/api/game/me/saves", cookie=cookie)
        assert code == 200
        assert any(x["name"] == "ZCode smoke" and x["nodeId"] == "open-street" for x in json.loads(body))
        print("同一数据目录内重启后，游客与实际存档均保留", flush=True)
    finally:
        stop(proc)

    # 已有目录不应被删除或悄悄切换成空库。
    broken = scratch / "broken"
    broken.mkdir()
    # 一个普通文件占据数据库目录，保证无法作为数据库打开。
    (broken / "pglite").write_text("must-not-be-deleted")
    failed = subprocess.run(["sh", "run.sh"], cwd=STAGE,
                            env={**env, "DATA_DIR": str(broken)},
                            capture_output=True, text=True, timeout=30)
    assert failed.returncode != 0
    assert (broken / "pglite").read_text() == "must-not-be-deleted"
    assert "已保留原目录" in failed.stderr
    print("损坏的已有路径失败时保留原数据，不回退到空库", flush=True)

if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="qf-zcode-smoke-") as directory:
        test_stage(Path(directory))
    print("ZCode smoke PASS")
