"""Prints scanner findings as GitHub annotations: place and rule, never values."""
import json
import pathlib
import sys


def findings(tool, report):
    if tool == 'gitleaks':
        for f in report:
            yield f['File'], f['StartLine'], f"{f['RuleID']} in commit {f['Commit'][:7]}"
    elif tool == 'semgrep':
        for f in report['results']:
            yield f['path'], f['start']['line'], f['check_id']
        for e in report['errors']:
            yield e.get('path', '.'), 1, f"semgrep {e.get('type')}"
    else:
        for result in report.get('Results', []):
            target = result['Target']
            for v in result.get('Vulnerabilities', []):
                yield target, 1, f"{v['VulnerabilityID']} {v['PkgName']} {v['InstalledVersion']}"
            for m in result.get('Misconfigurations', []):
                line = m.get('CauseMetadata', {}).get('StartLine', 1)
                yield target, line, f"{m['ID']} {m['Title']}"


tool, path = sys.argv[1], pathlib.Path(sys.argv[2])
if not path.exists():
    print(f'::error::{tool} wrote no report')
    sys.exit(0)
for file, line, what in list(findings(tool, json.loads(path.read_text()) or []))[:9]:
    print(f'::error file={file.removeprefix("/src/")},line={line}::{tool}: {what}')
