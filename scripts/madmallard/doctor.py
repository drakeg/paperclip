#!/usr/bin/env python3
"""Read-only, secret-free host capability diagnostics."""
import argparse
import json
import shutil
import subprocess

TOOLS = ('git', 'docker', 'cargo', 'rustc', 'ffmpeg', 'ffprobe', 'filmcraft-cli', 'gh')

def probe(name):
    path = shutil.which(name)
    if not path:
        return {'tool': name, 'status': 'missing'}
    try:
        result = subprocess.run([path, '-version' if name in ('ffmpeg', 'ffprobe') else '--version'], capture_output=True, timeout=10, check=False)
        return {'tool': name, 'status': 'ready' if result.returncode == 0 else 'failed'}
    except (OSError, subprocess.TimeoutExpired):
        return {'tool': name, 'status': 'failed'}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--require', nargs='*', choices=TOOLS, default=[])
    args = parser.parse_args()
    results = [probe(name) for name in TOOLS]
    print(json.dumps({'checks': results}, indent=2))
    return int(any(r['tool'] in args.require and r['status'] != 'ready' for r in results))

if __name__ == '__main__':
    raise SystemExit(main())
