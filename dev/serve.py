"""Starts a local server on the whole Beyzone folder and opens the card explorer.

usage:  python dev/serve.py        (then http://localhost:8765/dev/)
The page reads ressources/cards/*.json by fetch: it cannot work from a file:// address.
"""
import functools
import http.server
import threading
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # (always the files of the disk: this is for checking them)
        super().end_headers()


if __name__ == "__main__":
    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Handler, directory=str(ROOT)))
    url = f"http://localhost:{PORT}/dev/"
    print("Explorateur de cartes :", url, "(Ctrl+C pour arrêter)")
    threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
