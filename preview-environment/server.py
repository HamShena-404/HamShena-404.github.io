"""Serve the preview controls and Git snapshots on separate HTTP listeners."""

import argparse
import base64
import hashlib
import html
import io
import json
import mimetypes
import re
import subprocess
import tarfile
import tempfile
import threading
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
REMOTE = "https://github.com/HamShena-404/HamShena-404.github.io.git"
DEFAULT_BRANCH = "feature/preview-environment"
PRODUCTION = "https://hamshena-404.github.io"
BRANCH = re.compile(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,199}")
MAX_ARCHIVE = 64 * 1024 * 1024


def git(*args, cwd=ROOT.parent):
    return subprocess.check_output(
        ["git", "-c", "credential.interactive=false", *args],
        cwd=cwd, stderr=subprocess.PIPE, timeout=30,
    )


def origin(value):
    parsed = urlsplit(value)
    if (
        not re.fullmatch(r"https?://[A-Za-z0-9.-]+(?::[0-9]+)?/?", value)
        or (parsed.scheme != "https" and parsed.hostname not in {"localhost", "127.0.0.1"})
    ):
        raise argparse.ArgumentTypeError("Use an HTTPS origin or a loopback HTTP origin.")
    return value.rstrip("/")


def site_path(path):
    parts = PurePosixPath(path).parts
    return bool(parts) and all(
        part not in {"/", "preview-environment", "cms"} and not part.startswith(".")
        and "\\" not in part and ":" not in part
        for part in parts
    )


class Snapshots:
    def __init__(self, directory):
        self.directory = directory
        self.lock = threading.Lock()
        self.current = None
        self.fonts = {}
        try:
            source = git("show", "refs/heads/main:index.html")
        except subprocess.CalledProcessError:
            source = git("show", "HEAD:index.html")
        for name in ("VaporPixel", "MakinasFlat"):
            pattern = rb"font-family:\s*" + name.encode() + rb";\s*src:\s*url\(data:font/otf;base64,([A-Za-z0-9+/=]+)"
            match = re.search(pattern, source)
            if match:
                self.fonts[name] = base64.b64decode(match[1], validate=True)

    def load(self, branch, *, local=False):
        if not BRANCH.fullmatch(branch):
            raise ValueError("ブランチ名を確認してください。")
        ref = f"refs/heads/{branch}"
        if not self.lock.acquire(blocking=False):
            raise ValueError("取得中です。完了してから再試行してください。")
        try:
            git("check-ref-format", ref)
            if not local:
                git("fetch", "--no-tags", "--no-recurse-submodules", REMOTE, ref,
                    cwd=self.directory)
            source = ref if local else "FETCH_HEAD"
            cwd = ROOT.parent if local else self.directory
            sha = git("rev-parse", "--verify", f"{source}^{{commit}}", cwd=cwd).decode().strip()
            destination = self.directory / sha
            if not destination.exists():
                self.extract(sha, cwd, destination)
            current = {"branch": branch, "sha": sha}
            self.current = current
            return current
        finally:
            self.lock.release()

    def extract(self, sha, cwd, destination):
        archive = git("archive", "--format=tar", sha, cwd=cwd)
        if len(archive) > MAX_ARCHIVE:
            raise ValueError("配信できるサイズを超えています。")
        with tempfile.TemporaryDirectory(dir=self.directory) as staging:
            root = Path(staging) / "site"
            root.mkdir()
            with tarfile.open(fileobj=io.BytesIO(archive)) as files:
                for member in files:
                    if member.isfile() and site_path(member.name):
                        target = root / member.name
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target.write_bytes(files.extractfile(member).read())
            if not (root / "index.html").is_file():
                raise ValueError("選択したブランチに index.html がありません。")
            root.rename(destination)


class Handler(BaseHTTPRequestHandler):
    def __init__(self, *args, snapshots, config, site=False, **kwargs):
        self.snapshots = snapshots
        self.config = config
        self.site = site
        super().__init__(*args, **kwargs)

    def reply(self, status, content, mime="text/plain; charset=utf-8", *, headers=None, csp=""):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        if self.site:
            self.send_header("Content-Security-Policy",
                             f"frame-ancestors {self.config.control_origin}; object-src 'none'")
        else:
            site = self.config.site_origin or ""
            self.send_header("Content-Security-Policy",
                             "default-src 'self'; object-src 'none'; base-uri 'none'; "
                              f"frame-ancestors 'none'; frame-src {PRODUCTION} {site}; {csp}")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(content)

    def json(self, status, data):
        self.reply(status, json.dumps(data, ensure_ascii=False).encode(), "application/json")

    def status(self):
        return {"snapshot": self.snapshots.current, "site": self.config.site_origin,
                "production": PRODUCTION, "defaultBranch": DEFAULT_BRANCH}

    def control_page(self):
        style = (ROOT / "style.css").read_text(encoding="utf-8")
        script = (ROOT / "app.js").read_text(encoding="utf-8")
        template = (ROOT / "index.html").read_text(encoding="utf-8")
        config = html.escape(json.dumps(self.status(), ensure_ascii=False), quote=True)
        page = (template.replace("<!-- preview-config -->", config)
                .replace("<!-- preview-style -->", f"<style>{style}</style>")
                .replace("<!-- preview-script -->", f"<script>{script}</script>"))

        def digest(source):
            return base64.b64encode(hashlib.sha256(source.encode()).digest()).decode()

        policy = (f"style-src 'self' 'sha256-{digest(style)}'; "
                  f"script-src 'self' 'sha256-{digest(script)}'; font-src 'self'")
        self.reply(200, page.encode(), "text/html; charset=utf-8", csp=policy)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if self.site:
            self.get_site(path)
            return
        if path == "/api/status":
            self.json(200, self.status())
            return
        if path == "/":
            self.control_page()
            return
        if path in {"/style.css", "/app.js"}:
            filename = ROOT / path.lstrip("/")
            self.reply(200, filename.read_bytes(), mimetypes.guess_type(filename)[0] + "; charset=utf-8")
            return
        if path.startswith("/fonts/"):
            font = self.snapshots.fonts.get(path.removeprefix("/fonts/"))
            if font:
                self.reply(200, font, "font/otf")
                return
        self.reply(404, b"Not found")

    def get_site(self, path):
        if path == "/" and self.snapshots.current:
            location = "/s/" + self.snapshots.current["sha"] + "/"
            self.reply(302, b"", headers={"Location": location})
            return
        match = re.fullmatch(r"/s/([0-9a-f]{40})/(.*)", path)
        if match:
            sha, name = match.groups()
            if name.endswith("/") or not name:
                name += "index.html"
            if site_path(name):
                target = self.snapshots.directory / sha / name
                if target.is_file():
                    mime = mimetypes.guess_type(target)[0] or "application/octet-stream"
                    if mime.startswith("text/"):
                        mime += "; charset=utf-8"
                    self.reply(200, target.read_bytes(), mime)
                    return
        self.reply(404, b"Not found")

    def do_POST(self):
        if self.site or self.path != "/api/snapshot":
            self.reply(404, b"Not found")
            return
        if (
            not self.config.site_origin
            or self.headers.get("Origin") != self.config.control_origin
            or self.headers.get("Content-Type") != "application/json"
        ):
            self.reply(403, b"Forbidden")
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 1024:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            branch = data.get("branch") if isinstance(data, dict) else None
            if not isinstance(branch, str):
                raise ValueError
        except ValueError:
            self.json(400, {"error": "ブランチ名を確認してください。"})
            return
        try:
            snapshot = self.snapshots.load(branch)
        except ValueError as error:
            self.json(400, {"error": str(error)})
        except (subprocess.SubprocessError, OSError, tarfile.TarError):
            self.json(502, {"error": "取得できませんでした。GitHub のブランチ名と接続を確認してください。"})
        else:
            self.json(200, {"snapshot": snapshot})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--control-origin", required=True, type=origin)
    parser.add_argument("--site-origin", type=origin)
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--control-port", default=3000, type=int)
    parser.add_argument("--site-port", default=3001, type=int)
    args = parser.parse_args()
    if args.site_origin == args.control_origin:
        parser.error("The site and controls require different origins.")
    with tempfile.TemporaryDirectory(prefix="ham404-preview-") as directory:
        directory = Path(directory)
        git("init", "--bare", cwd=directory)
        snapshots = Snapshots(directory)
        snapshots.load(DEFAULT_BRANCH, local=True)
        handler = partial(Handler, snapshots=snapshots, config=args)
        with ThreadingHTTPServer((args.bind, args.control_port), handler) as controls:
            if not args.site_origin:
                controls.serve_forever()
                return
            with ThreadingHTTPServer((args.bind, args.site_port), partial(handler, site=True)) as site:
                threading.Thread(target=site.serve_forever, daemon=True).start()
                controls.serve_forever()


if __name__ == "__main__":
    main()
