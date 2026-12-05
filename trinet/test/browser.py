"""Exercise the public Studio at its deployment prefix. Run with Python Playwright."""
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PREFIX = "/TriNet/"
REGISTRY = "https://raw.githubusercontent.com/xulytiengviet/B27-G2P/41c727e6f26df0cf50de259ace1e0553fe2646f5/data/"


class Static(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        if not self.path.startswith(PREFIX):
            self.send_error(404)
            return
        self.path = "/" + self.path[len(PREFIX):]
        super().do_GET()

    def log_message(self, *args):
        pass


def check(page, url, registry, converter):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    # No microphone, speech service, private files or external requests needed by CI.
    page.add_init_script("""
      window.micStarts = 0;
      window.SpeechRecognition = class {
        start() {
          window.micStarts++;
          this.onresult({results: [[{transcript: 'Xin chào Việt Nam.'}]]});
          this.onend();
        }
        abort() {}
      };
    """)
    loc = page.locator
    page.route(REGISTRY + "*", lambda route: route.abort())
    page.goto(url)
    expect(loc("#mode")).to_have_text("Bản mẫu")
    expect(loc("#result")).to_have_text("Toiy iwy tizb Vidf.")
    expect(loc(".chart circle")).to_have_count(12)
    page.unroute(REGISTRY + "*")
    # Serve exact upstream bytes through the browser's normal hash verification.
    for name in ["registry-v1.tsv", "ambiguity.jsonl"]:
        payload = (registry / "data" / name).read_bytes()
        page.route(REGISTRY + name, lambda route, request, body=payload:
                   route.fulfill(body=body, content_type="text/plain"))
    page.click("#retry")
    expect(loc("#mode")).to_have_text("B27-G2P")
    expect(loc("#phone")).to_have_text("t̪ˈiɛɜŋ")
    page.click("#table-view")
    expect(loc("#plot-body tbody tr")).to_have_count(4)
    page.click("#swap")
    page.fill("#input", "mil mof")
    page.click("#forms button:text-is('mỳ')")
    expect(loc("#result")).to_have_text("mỳ mộ")
    expect(loc("#phone")).to_have_text("Khác mục từ gốc")
    page.click("#result [data-i='2']")
    expect(loc("#caution")).to_contain_text("va chạm")
    with page.expect_download() as saved:
        page.click("#json")
    document = json.loads(Path(saved.value.path()).read_bytes())
    assert document["tokens"]["exact"] and document["analysis"]["spans"][0]["manual"]
    assert document["readings"][0]["phone"] is None
    page.click("#swap")
    page.fill("#input", "Tiếng Việt\n👋 OpenAI https://ví.vn <img>")
    assert "\n👋 OpenAI https://ví.vn" in loc("#result").text_content()
    assert loc("#result img").count() == 0
    expect(loc("#check")).to_contain_text("Khôi phục")
    page.click("#clear")
    expect(loc("#empty")).to_be_visible()
    page.select_option("#example", "1")
    expect(loc("#result")).to_have_text("ma mal maj maz mas mar")
    page.click("#alphabet")
    expect(loc("#symbols button")).to_have_count(27)
    loc("#symbols button").last.click()
    expect(loc("#formula")).to_contain_text("ID 26")
    page.keyboard.press("Escape")
    page.click("#sources")
    loc("#file").set_input_files({
        "name": "wrong.js", "mimeType": "text/javascript", "buffer": b"window.untrusted=true"
    })
    expect(loc("#file-state")).to_contain_text("SHA-256 không khớp")
    assert not page.evaluate("window.untrusted")
    if converter:
        loc("#file").set_input_files(converter)
        expect(loc("#mode")).to_have_text("Audit-Safe 5.0")
        page.keyboard.press("Escape")
        page.select_option("#from", "cvn")
        page.select_option("#to", "cqn")
        page.fill("#input", "Toiy iwy tizb Vidf.")
        expect(loc("#result")).to_have_text("Tôi yêu tiếng Việt.")
        page.click("#sources")
        page.click("#unload")
        expect(loc("#mode")).to_have_text("B27-G2P")
    page.keyboard.press("Escape")
    page.click("#dictate")
    assert page.evaluate("window.micStarts") == 0
    page.click("#record")
    expect(loc("#transcript")).to_have_text("Xin chào Việt Nam.")
    page.click("#apply-speech")
    expect(loc("#result")).to_have_text("Xin chaol Vidf Nam.")
    page.click("#say")
    page.click("#voice-dialog a")
    expect(loc("#command")).to_contain_text("tts --engine piper")
    page.select_option("#os", "sh")
    expect(loc("#setup")).to_contain_text("export CVNSS_CONVERTER")
    for task in ["llm", "stt"]:
        page.click("nav [href='#" + task + "']")
        expect(loc("#command")).to_contain_text("cli.mjs " + task)
    for width in [320, 390, 820, 1440]:
        page.set_viewport_size({"width": width, "height": 800})
        for section in ["kiem-chung", "studio", "tich-hop"]:
            page.click("nav [href='#" + section + "']")
            expect(loc("#" + section)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, section)
    assert not errors, errors


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), Static) as server, sync_playwright() as p:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            browser = p.chromium.launch(executable_path=os.getenv("CHROME_BIN") or None)
            check(browser.new_page(), f"http://127.0.0.1:{server.server_port}{PREFIX}",
                  Path(os.environ["B27_G2P_DIR"]), os.getenv("CVNSS_CONVERTER"))
            browser.close()
            print("Studio browser checks passed.")
        finally:
            server.shutdown()
