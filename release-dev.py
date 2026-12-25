import datetime
import json
import os
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile

REPO = 'shiro-ka/YT-Aq'
TAG = 'dev'
ADDON_ID = 'ytaq@lab49'
ROOT = os.path.dirname(os.path.abspath(__file__))
API = 'https://api.github.com/repos/' + REPO
DOWNLOAD = 'https://github.com/' + REPO + '/releases/download/' + TAG + '/'


def api(method, url, data=None, content_type='application/json'):
    req = urllib.request.Request(url, data=data, method=method, headers={
        'Authorization': 'Bearer ' + os.environ['GH_TOKEN'],
        'Accept': 'application/vnd.github+json',
        'Content-Type': content_type,
    })
    with urllib.request.urlopen(req) as res:
        body = res.read()
        return json.loads(body) if body else None


def stamp(base):
    now = datetime.datetime.now()
    return '%s.%s.%d' % (base, now.strftime('%Y%m%d'), int(now.strftime('%H%M')))


def build(version):
    dirty = subprocess.run(['git', '-C', ROOT, 'status', '--porcelain', '--untracked-files=no', '--', '.', ':!.claude'], check=True, capture_output=True, text=True).stdout.strip()
    if dirty:
        print('コミットしていない変更は入りません:\n' + dirty, file=sys.stderr)
    tree = tempfile.mkdtemp()
    archive = subprocess.run(['git', '-C', ROOT, 'archive', 'HEAD'], check=True, capture_output=True).stdout
    subprocess.run(['tar', '-x', '-C', tree], input=archive, check=True)
    subprocess.run([os.path.join(tree, 'build-xpi.sh')], check=True, stdout=subprocess.DEVNULL)
    src = os.path.join(tree, 'YTaq.xpi')
    out = os.path.join(os.environ.get('TMPDIR', '/tmp'), 'YTaq-%s.xpi' % version)
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == 'manifest.json':
                manifest = json.loads(data)
                manifest['version'] = version
                manifest['browser_specific_settings']['gecko']['update_url'] = DOWNLOAD + 'updates.json'
                data = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
            zout.writestr(item, data)
    return out


def sign(xpi):
    work = tempfile.mkdtemp()
    src = os.path.join(work, 'src')
    out = os.path.join(work, 'out')
    with zipfile.ZipFile(xpi) as z:
        z.extractall(src)
    keep = ('HOME', 'TMPDIR', 'LANG', 'WEB_EXT_API_KEY', 'WEB_EXT_API_SECRET', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE')
    env = {k: v for k, v in os.environ.items() if k in keep or k.lower() in ('http_proxy', 'https_proxy', 'no_proxy', 'all_proxy')}
    env.update(NODE_USE_ENV_PROXY='1', PATH=os.path.expanduser('~/.local/node/bin') + ':' + os.environ.get('PATH', ''))
    subprocess.run(['npx', '-y', 'web-ext@8.10.0', 'sign', '--channel=unlisted', '--source-dir', src, '--artifacts-dir', out,
                    '--approval-timeout', '900000'], check=True, env=env, stdout=sys.stderr)
    signed = [f for f in os.listdir(out) if f.endswith('.xpi')]
    if not signed:
        raise SystemExit('署名した xpi が見つからない')
    return os.path.join(out, signed[0])


def release():
    try:
        return api('GET', API + '/releases/tags/' + TAG)
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
    return api('POST', API + '/releases', json.dumps({
        'tag_name': TAG, 'target_commitish': 'main', 'name': TAG, 'prerelease': True, 'body': ''
    }).encode())


def upload(rel, name, data, content_type):
    url = rel['upload_url'].split('{')[0] + '?name=' + name
    api('POST', url, data, content_type)


def main():
    with open(os.path.join(ROOT, 'manifest.json')) as f:
        version = stamp(json.load(f)['version'])
    xpi = sign(build(version))
    name = os.path.basename(xpi)
    updates = {'addons': {ADDON_ID: {'updates': [{'version': version, 'update_link': DOWNLOAD + name}]}}}

    rel = release()
    old = rel.get('assets', [])
    for asset in old:
        if asset['name'] == name:
            api('DELETE', API + '/releases/assets/%d' % asset['id'])
    with open(xpi, 'rb') as f:
        upload(rel, name, f.read(), 'application/x-xpinstall')
    for asset in old:
        if asset['name'] == 'updates.json':
            api('DELETE', API + '/releases/assets/%d' % asset['id'])
    upload(rel, 'updates.json', json.dumps(updates, indent=2).encode(), 'application/json')
    for asset in old:
        if asset['name'] not in (name, 'updates.json'):
            api('DELETE', API + '/releases/assets/%d' % asset['id'])
    print(version, DOWNLOAD + name)


if __name__ == '__main__':
    sys.exit(main())
