"""Check the Firefox package and run the popup against a disposable local site."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import tempfile
import threading
from zipfile import ZipFile

from selenium import webdriver


HOST = "127.0.0.1"
PACKAGE = Path("public/faultline-firefox.zip").resolve()
ADDON = "faultline@lowkeybuilds.dev"
finished = threading.Event()


class Site(BaseHTTPRequestHandler):
    def do_GET(self):
        body = b"ok"
        self.send_response(404 if self.path.startswith("/missing") else 200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/checks":
            return self.do_GET()
        self.server.result = self.rfile.read(int(self.headers["Content-Length"])).decode()
        self.send_response(204)
        self.end_headers()
        finished.set()


# The toolbar would normally grant access. Grant loopback to the test copy only
# and put the popup in an extension frame while the website is the selected tab.
CHECK = """
async function run() {
  const origin = location.hash.slice(1)
  const target = await browser.tabs.create({url: origin})
  const wait = async (fn,label) => {
    for(let i=0;i<120;i++){
      if(await fn())return
      await new Promise(resolve=>setTimeout(resolve,50))
    }
    throw Error("Timeout: "+label)
  }
  await wait(async()=> (await browser.tabs.get(target.id)).status === "complete","target")
  const frame = document.createElement("iframe")
  frame.src="popup.html"
  document.body.append(frame)
  const el = sel => frame.contentDocument?.querySelector(sel)
  await wait(()=>el("#setup") && !el("#setup").hidden,"popup")
  const report = async () => (await browser.storage.session.get("report")).report
  const check = (ok,msg) => { if(!ok) throw Error(msg) }
  async function start(mode){
    document.title="Starting "+mode
    el('[data-mode="'+mode+'"]').click()
    el("#path").value="/api/"
    el("#start").click()
    await wait(()=>!el("#running").hidden || el("#error").textContent, "start "+mode)
    check(!el("#error").textContent,el("#error").textContent)
  }
  async function stop(){
    el("#stop").click()
    await wait(()=>!el("#setup").hidden, "stop")
    await request("/api/result","GET",200)
  }
  async function request(path,method,expected){
    const [result] = await browser.tabs.executeScript(target.id, {
      code: "(async()=>{try{const r=await window.wrappedJSObject.fetch("+JSON.stringify(path)+
        ",cloneInto({method:"+JSON.stringify(method)+"}, window));await r.text();return r.status}catch(e){return String(e)}})()"
    })
    check(expected===0 ? String(result).includes("NetworkError") : result===expected, path+" expected "+expected+", got "+result)
  }
  await start("watch")
  await browser.tabs.reload(target.id)
  await wait(async()=> (await browser.tabs.get(target.id)).status === "complete","reload")
  await request("/missing?private=secret","GET",404)
  await wait(async()=> (await report()).rows.some(r=>r.status===404),"monitoring")
  check(!JSON.stringify(await report()).includes("secret"),"query in report")
  const board = document.createElement("iframe")
  board.src="dashboard.html"
  document.body.append(board)
  await wait(()=>board.contentDocument?.querySelector(".Failed"),"dashboard")
  await stop()
  for(const mode of ["delay","timeout","offline","http"]){
    await start(mode)
    const then=Date.now()
    await request("/api/result","GET",mode==="delay"?200:mode==="http"?500:0)
    const elapsed=Date.now()-then
    if(mode==="delay")check(elapsed>=950,"missing latency")
    if(mode==="timeout")check(elapsed>=2950,"missing timeout")
    await request("/api/result","POST",200)
    await request("/outside","GET",200)
    await wait(async()=> (await report()).rows.some(r=>r.test),mode+" reporting")
    await stop()
  }
  await start("watch")
  await browser.tabs.remove(target.id)
  await wait(async()=>!(await report()).active,"tab close")
  document.title="Passed"
}
run().catch(e=>document.title="Failed: "+e.message+" "+e.stack).finally(()=>
  fetch(location.hash.slice(1)+"checks",{method:"POST", body:document.title})
)
"""


def run():
    options = webdriver.FirefoxOptions()
    options.add_argument("-headless")

    with tempfile.TemporaryDirectory() as folder, ThreadingHTTPServer((HOST, 0), Site) as site:
        threading.Thread(target=site.serve_forever, daemon=True).start()
        with webdriver.Firefox(options=options) as driver:
            print("Firefox", driver.capabilities["browserVersion"], flush=True)
            assert driver.install_addon(str(PACKAGE), temporary=True) == ADDON
            driver.uninstall_addon(ADDON)
            package = Path(folder) / "test.xpi"
            with ZipFile(PACKAGE) as source, ZipFile(package, "w") as dest:
                meta = json.loads(source.read("manifest.json"))
                assert "debugger" not in meta["permissions"]
                assert all("://" not in p for p in meta["permissions"])
                meta["permissions"].append("http://127.0.0.1/*")
                meta["background"]["scripts"].append("launch.js")
                origin = f"http://{HOST}:{site.server_port}/"
                dest.writestr("launch.js", 'browser.tabs.create({url:browser.runtime.getURL("check.html") + "#' + origin + '"})')
                for name in source.namelist():
                    if name != "manifest.json":
                        dest.writestr(name, source.read(name))
                dest.writestr("manifest.json", json.dumps(meta))
                dest.writestr("check.html", '<body><script src="check.js"></script></body>')
                dest.writestr("check.js", CHECK)
            driver.install_addon(str(package), temporary=True)
            try:
                assert finished.wait(45), "No result received from Firefox"
                print("Firefox test", site.result)
                assert site.result == "Passed", site.result
            finally:
                Path("artifacts").mkdir(exist_ok=True)
                for tab in driver.window_handles:
                    driver.switch_to.window(tab)
                    print("Test tab", driver.title)
                    if driver.current_url.startswith("moz-extension://"):
                        driver.save_screenshot("artifacts/firefox.png")
        site.shutdown()


if __name__ == "__main__":
    run()
