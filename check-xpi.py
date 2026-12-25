import json
import posixpath
import re
import sys
import zipfile

HTML_REF = re.compile(r'''<(?:script|link|img|iframe|source)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"'#?]+)''', re.I)
JS_REF = re.compile(r'''(?:(?<![\w.$-])import\s*(?:[^'"()]*?\bfrom\s*)?|(?<![\w.$-])import\s*\(\s*|\bnew\s+Worker\s*\(\s*)["']([^"'#?]+)["']''')
ROOT_REF = re.compile(r'''\bgetURL\s*\(\s*["']([^"'#?]+)["']''')
CSS_REF = re.compile(r'''(?:url\(\s*["']?|@import\s+["'])([^"')#?]+)''')


def manifest_refs(m):
    out = []

    def add(v):
        if isinstance(v, str):
            out.append(v)
        elif isinstance(v, list):
            for x in v:
                add(x)
        elif isinstance(v, dict):
            for x in v.values():
                add(x)

    bg = m.get('background', {})
    add(bg.get('scripts'))
    add(bg.get('page'))
    add(bg.get('service_worker'))
    for key in ('action', 'browser_action', 'page_action', 'sidebar_action'):
        a = m.get(key, {})
        add(a.get('default_popup'))
        add(a.get('default_icon'))
        add(a.get('default_panel'))
    add(m.get('icons'))
    add(m.get('options_ui', {}).get('page'))
    add(m.get('options_page'))
    add(m.get('chrome_url_overrides'))
    add(m.get('devtools_page'))
    for cs in m.get('content_scripts', []):
        add(cs.get('js'))
        add(cs.get('css'))
    for w in m.get('web_accessible_resources', []):
        add(w.get('resources') if isinstance(w, dict) else w)
    return [r.lstrip('/') for r in out if '*' not in r and not re.match(r'^[a-z-]+:', r)]


def local(ref):
    return not re.match(r'^(?:[a-z][a-z0-9+.-]*:|//)', ref, re.I)


def main(path):
    z = zipfile.ZipFile(path)
    names = set(z.namelist())
    m = json.loads(z.read('manifest.json'))
    todo = [(r, 'manifest.json') for r in manifest_refs(m)]
    seen = set()
    missing = []
    while todo:
        ref, by = todo.pop()
        if ref in seen:
            continue
        seen.add(ref)
        if ref not in names:
            missing.append('%s (%s から)' % (ref, by))
            continue
        ext = ref.rsplit('.', 1)[-1].lower()
        pat = {'html': HTML_REF, 'htm': HTML_REF, 'js': JS_REF, 'mjs': JS_REF, 'css': CSS_REF}.get(ext)
        if not pat:
            continue
        text = z.read(ref).decode('utf-8', 'replace')
        for r in pat.findall(text):
            if not local(r):
                continue
            full = posixpath.normpath(r.lstrip('/') if r.startswith('/') else posixpath.join(posixpath.dirname(ref), r))
            todo.append((full, ref))
        if pat is JS_REF:
            for r in ROOT_REF.findall(text):
                todo.append((posixpath.normpath(r.lstrip('/')), ref))
    gecko = m.get('browser_specific_settings', {}).get('gecko', {})
    if 'update_url' in gecko:
        print('manifest に update_url がある: ' + gecko['update_url'], file=sys.stderr)
        sys.exit(1)
    if not re.fullmatch(r'\d+\.\d+', m.get('version', '')):
        print('manifest の version が公開の形(2.1 など)ではない: ' + m.get('version', ''), file=sys.stderr)
        sys.exit(1)
    if missing:
        print('xpi に入っていないファイル:', file=sys.stderr)
        for x in sorted(missing):
            print('  ' + x, file=sys.stderr)
        sys.exit(1)
    print('check-xpi: %d 件の参照を確かめた' % len(seen))


if __name__ == '__main__':
    main(sys.argv[1])
