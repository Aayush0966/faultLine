from pathlib import Path
import base64,json,shutil
r=Path('ridge'); ext=r/'extension'
fonts='\n'.join(Path(p).read_text() for p in ['/usr/share/licenses/inter-font/LICENSE.txt','/usr/share/licenses/ttf-jetbrains-mono-nerd/OFL.txt'])
assets={'inter.woff':Path('work/face.woff'),'jet.woff':Path('work/mono.woff'),'range.webp':r/'range.webp'}
for name,src in assets.items():shutil.copyfile(src,ext/name)
(ext/'LICENSES.txt').write_text(fonts)
css=(r/'main.css').read_text();js=(r/'app.js').read_text()
(ext/'main.css').write_text(css);(ext/'app.js').write_text(js)
for name,src in assets.items():
 mime='image/webp' if name.endswith('webp') else 'font/woff'
 css=css.replace(name,'data:'+mime+';base64,'+base64.b64encode(src.read_bytes()).decode())
mark='<path d="M1 29 14 6h6L7 29zm9.5 0L24 5l13 24h-7l-6-12-7 12z"/><path fill="#ee7139" d="m21 29 3-6 3 6z"/>'
(r/'tile.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44"><rect width="44" height="44" rx="10" fill="#115743"/><g fill="#fcf6e7" transform="translate(3 5)">'+mark+'</g></svg>')
icons={
'sim':'<path d="M2 12h4l4-9 4 18 4-9h4"/>',
'history':'<path d="M3 11a9 9 0 1 1 2 7m-2-13v6h6m3-4v5l4 2"/>',
'ext':'<path d="M9 5H4v6a3 3 0 1 0 0 6v4h6a3 3 0 1 1 6 0h4v-6a3 3 0 1 0 0-6V5h-5a3 3 0 1 0-6 0Z"/>',
'help':'<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2.2m0 3v.01"/>',
'moon':'<path d="M20.8 14A9.3 9.3 0 0 1 10 3.2a9.2 9.2 0 1 0 10.8 10.8Z"/>',
'sun':'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5m11-11L19 5"/>',
'down':'<path d="m5 9 7 7 7-7"/>',
'reset':'<path d="M3 10a9 9 0 1 1 2 8m-2-14v6h6"/>',
'latency':'<path d="M4 18a10 10 0 1 1 16 0zM12 14l5-6M6 11l1 1m5-5v1"/><circle cx="12" cy="14" r="1.2"/>',
'error':'<path d="M10 4q2-3 4 0l8 14q1 3-2 3H4q-3 0-2-3zM12 9v5m0 3v.1"/>',
'timeout':'<path d="M5 3h14M5 21h14M7 3v4q0 2 5 5 5 3 5 5v4M17 3v4q0 2-5 5-5 3-5 5v4m0-14h10"/>',
'offline':'<path d="m3 3 18 18M2 8q1-1 3.5-2m4-.8Q17 4 22 8M5 12q2-2 5-2m5 .2q2.5.5 4 1.8M8.5 16q3-3 7 0M12 20v-.2"/>',
'go':'<path d="M6 4q0-1.3 1.2-.6l13 8q1 .6 0 1.2l-13 8Q6 21.3 6 20z"/>',
'stop':'<rect x="5" y="5" width="14" height="14" rx="2"/>',
'pause':'<path d="M8 5v14M16 5v14" stroke-width="3"/>',
'arr':'<path d="m14 6 6 6-6 6M4 12h16"/>',
'external':'<path d="M5 19 19 5M7 5h12v12"/>',
'close':'<path d="m5 5 14 14M19 5 5 19"/>',
'shield':'<path d="m12 2 8 3v6q0 7-8 11-8-4-8-11V5zM9 12l2 2 4-5"/>'
}
symbols='<svg aria-hidden="true" style="position:absolute;width:0;height:0"><defs>'+''.join(f'<symbol viewBox="0 0 24 24" id="i-{k}">{v}</symbol>' for k,v in icons.items())+'</defs></svg>'
def i(k):return '<svg aria-hidden="true"><use href="#i-'+k+'"/></svg>'
def tool(k,t,cl):return f'<button class="square {cl}" title="{t}" aria-label="{t}">{i(k)}</button>'
theme=tool('moon','Dark mode','theme')
logo='<div class="wordmark"><svg viewBox="0 0 38 34" aria-hidden="true" fill="currentColor"><g fill="currentColor">'+mark+'</g></svg>Faultline</div>'
def banner(pop=False):
 return f'''<div class="banner"><div class="scene" aria-hidden="true"></div>
 <div class="env status" role="status"><span class="led"></span><span class="phase">Ready to simulate</span></div>
 <div class="host"><{"span" if pop else "h1"} class="site">localhost:3000</{"span" if pop else "h1"}>{i('down')}<select class="endpoint" aria-label="Demo host"><option>localhost:3000</option><option>shop.test</option><option>studio.test</option></select></div>'''+('' if pop else '''
 <div class="metrics"><div><div class="label">Response time</div><div class="metric"><span id="latency">124</span><small>ms</small></div></div>
 <div><div class="label">Success rate</div><div class="metric" id="success">100%</div></div>
 <div><div class="label">Requests</div><div class="metric" id="count">1,284</div></div></div>''')+'</div>'
def controls(prefix):
 tabs=''.join(f'<button class="fault" data-mode="{j}" aria-pressed="{str(j==0).lower()}">{i(icon)}{text}</button>' for j,(icon,text) in enumerate([('latency','Latency'),('error','HTTP error'),('timeout','Timeout'),('offline','Offline')]))
 def slider(name,label,mini,maxi,initial,step,unit):
  key=prefix+name
  return f'''<div class="setting {name}"><div class="fieldHead"><label for="{key}">{label}</label><output for="{key}"></output></div>
  <input type="range" id="{key}" min="{mini}" max="{maxi}" step="{step}" value="{initial}"><div class="scale between"><span>{mini} {unit}</span><span>{maxi:,} {unit}</span></div></div>'''
 return f'''<div class="panel"><div class="heading"><h2>Fault settings</h2><button class="reset footlink">{i("reset")}Reset</button></div>
 <div class="faults" role="group" aria-label="Fault type">{tabs}</div><div class="controlgrid">
 {slider('delay','Added delay',0,3000,1000,50,'ms')}
 <div class="setting custom" hidden><div class="fieldHead"><label for="{prefix}custom">Error</label></div><div class="select"><span></span>{i("down")}<select id="{prefix}custom"></select></div></div>
 {slider('duration','Duration',1,60,15,1,'s')}
 </div>
 <div class="bottomRun"><button class="go">{i("go")}<span>Start simulation</span></button></div></div>'''
def popup(native=False):
 return f'''<section class="popup" aria-label="Faultline extension"><div class="between popupTop">{logo}<div class="row">{theme}{tool('help','Quick guide','help') if native else tool('close','Close popup','dismiss')}</div></div>
 {banner(True)}{controls('ext')}
 <div class="between popupFoot"><span class="row">{i('shield')}Demo only</span><button class="footlink launch">Open dashboard {i('external')}</button></div></section>'''
def table(key):
 return '<table><thead><tr><th>Time</th><th>Method</th><th>Path</th><th>Status</th><th>Duration</th></tr></thead><tbody id="'+key+'"></tbody></table>'
def heading(text):return f'<div class="heading"><h2>{text}</h2>{tool("close","Close","dismiss")}</div>'
guide=f'''<dialog id="guide">{heading("Using Faultline")}<p>This is a design sandbox. It generates sample requests for the selected demo host. Your browser traffic stays untouched.</p>
<p><b>Latency</b> adds a delay. <b>HTTP error</b> returns your selected status code. <b>Timeout</b> waits for the deadline. <b>Offline</b> simulates a lost connection.</p>
<p>Choose a duration and start a run. Stop it early or wait for automatic recovery. Open the dashboard to see the graph and session history.</p>
<p>The extension popup and dashboard share settings and the last 50 runs locally. Clear them from Run history.</p></dialog>'''
dashboard=f'''<header class="bar"><div class="wrap between">{logo}
<nav aria-label="Main"><button class="tab" id="sim" aria-pressed="true">{i("sim")}Simulator</button><button class="tab" id="runs" aria-pressed="false">{i("history")}Run history</button></nav>
<div class="actions row"><button class="action" id="showExt">{i("ext")}Extension</button><div class="divider"></div><div class="row">{theme}{tool("help","Quick guide","help")}</div></div></div></header>
<main class="wrap"><div class="zone" id="dashboard">{banner()}
<div class="layout"><section class="box">{controls("web")}</section>
<section class="box activity">
<div class="heading"><h2>Network activity</h2><div class="row tools"><div class="legend">Response time</div>{tool("pause","Pause chart","freeze")}</div></div>
<div class="chart"><canvas aria-label="Simulated response times for the last minute"></canvas><div class="tip" hidden></div></div>
<div class="logs"><div class="heading"><h2>Recent requests</h2><button class="footlink" id="view">{'View all '+i('arr')}</button></div>
{table('latest')}</div>
</section></div></div>
<section class="zone box" id="history" hidden><div class="heading"><h2>Run history</h2><button id="clear" class="action">Clear history</button></div><div id="entries" class="scroll"></div></section>
<footer class="between"><span class="row">{i('shield')}Local simulation only. No real requests are affected.</span><button class="footlink help">How it works {i('arr')}</button></footer>
</main><dialog id="extension">{popup()}</dialog><dialog id="requests">{heading('Request log')}<div class="scroll">{table('full')}</div></dialog>'''
def html(body,standalone=False,inline=False):
 return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Faultline — {'Extension' if standalone else 'Network simulator'}</title>'''+('<style>'+css+'</style>' if inline else '<link rel="stylesheet" href="main.css">')+'</head><body'+(' class="standalone"' if standalone else '')+'>'+symbols+body+guide+('<script>'+js+'</script>' if inline else '<script src="app.js"></script>')+'</body></html>'+('<!--'+fonts.replace('--','—')+'-->' if inline else '')
(ext/'popup.html').write_text(html(popup(True),True))
(ext/'dashboard.html').write_text(html(dashboard))
(r/'dist/index.html').write_text(html(dashboard,inline=True))
sizes={str(n):f'icon{n}.png' for n in [16,32,48,128]}
(ext/'manifest.json').write_text(json.dumps({'manifest_version':3,'name':'Faultline — UI Preview','version':'1.0.0','description':'Explore a local demonstration of latency, HTTP errors, timeouts and offline states using sample traffic.','icons':sizes,'action':{'default_popup':'popup.html','default_icon':sizes,'default_title':'Faultline'}},indent=2))
