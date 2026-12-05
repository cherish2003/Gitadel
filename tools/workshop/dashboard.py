"""Local, self-contained companion display updated from actual receipt events."""
import html,json,pathlib
def render(path,record):
    esc=lambda s:html.escape(str(s))
    status=record['history'][-1]['state'];finished=status in {'Failed','Rejected','Applied','Cancelled','Rolled back'}
    stages=''.join('<li>'+esc(item['state'])+' <time>'+esc(item['utc'])+'</time></li>' for item in record['history'])
    checks=''.join('<details><summary>Run '+str(i+1)+' · '+('passed' if r['success'] else 'failed')+'</summary><pre>'+esc(r['logs'])+'</pre></details>' for i,r in enumerate(record.get('verification',[])))
    body=f"""<!doctype html><html lang="en"><meta charset=utf-8><meta name=viewport content="width=device-width">{'' if finished else '<meta http-equiv=refresh content=2>'}<title>Move review</title><style>*{{box-sizing:border-box}}body{{margin:0 auto;padding:4vw;max-width:1080px;background:#11252b;color:#eaf4ef;font:16px/1.5 system-ui}}h1{{font-size:clamp(2rem,5vw,4rem);margin:.25em 0}}article,details{{background:#213940;border-radius:12px;margin:1em 0;padding:1em}}time,small{{color:#a4cabd}}li{{padding:.35em}}pre{{white-space:pre-wrap;overflow-wrap:anywhere;color:#ffde95}}summary{{cursor:pointer}}code{{overflow-wrap:anywhere}}</style><small>Gitadel · Move review</small><h1>{esc(record['move'].title())}</h1><p>{esc(record['intent'])}</p><p><code>{esc(record['target'])}</code></p><article><strong>{esc(status)}</strong><ol>{stages}</ol></article><details open><summary>Proposed change</summary><pre>{esc(record.get('patch') or 'No source change')}</pre></details>{checks}<p>{esc(record.get('error',''))}</p>"""
    pathlib.Path(str(path)+'.html').write_text(body)
