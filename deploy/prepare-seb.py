"""Generate an editable SEB profile for campus IT. Never distribute this plaintext draft."""
import plistlib
import sys
from urllib.parse import urlsplit

if len(sys.argv) != 3:
    raise SystemExit('Usage: python3 prepare-seb.py https://lab.campus.internal /private/draft.seb')
origin = sys.argv[1]
url = urlsplit(origin)
if (url.scheme != 'https' or not url.hostname or url.username or url.password or
        url.path or url.query or url.fragment or '*' in origin or not sys.argv[2].endswith('.seb')):
    raise SystemExit('Use the exact HTTPS LAB_ORIGIN without a path and a .seb output file.')
config = {
    'startURL': origin + '/',
    'sebConfigPurpose': 0,
    'sendBrowserExamKey': True,
    'allowSwitchToApplications': False,
    'allowBrowsingBackForward': False,
    'allowDownUploads': False,
    'allowDeveloperConsole': False,
    'enableBrowserWindowToolbar': False,
    'enableJavaScript': True,
    'monitorProcesses': True,
    'URLFilterEnable': True,
    'URLFilterEnableContentFilter': True,
    'URLFilterRules': [{'active': True, 'regex': False, 'action': 1, 'expression': origin + '/*'}],
}
with open(sys.argv[2], 'xb') as output:
    plistlib.dump(config, output)
print('IT draft only. Review in SEB Config Tool, set exit credentials, encrypt, save and enrol the final key.')
