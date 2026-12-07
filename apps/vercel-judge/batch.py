"""Runs one submission. Contestant processes see only their current stdin."""
import json
import time
from pathlib import Path
from runner import run

LIMIT = 65536
INPUT = Path('input.txt')


def normalize(value):
    value = value.replace('\r\n', '\n')
    return value[:-1] if value.endswith('\n') else value


def judge():
    job = json.loads(Path('cases.json').read_text(encoding='utf-8'))
    start = time.monotonic()
    runtime = 0
    output = ''
    groups = job.get('groups')
    suites = groups if groups is not None else [{'tests': job['tests']}]
    outcomes = []
    points = 0
    first_failure = None
    for group in suites:
        verdict = 'AC'
        for case in group['tests']:
            if time.monotonic() - start >= 28:
                return {'verdict': 'JUDGE_ERROR'}
            INPUT.write_bytes(case['input'].encode('utf-8'))
            result = run()
            runtime += result['runtimeMs']
            if job['kind'] == 'run':
                output = (output + result['stdout'] +
                          ('\n' + result['stderr'] if result['stderr'] else ''))[:LIMIT]
            if result['verdict'] == 'JUDGE_ERROR':
                return {'verdict': 'JUDGE_ERROR'}
            if result['verdict'] != 'OK':
                verdict = result['verdict']
                break
            if normalize(result['stdout']) != normalize(case['output']):
                verdict = 'WA'
                break
        if verdict != 'AC' and first_failure is None:
            first_failure = verdict
        if groups is not None:
            outcomes.append({'id': group['id'], 'verdict': verdict})
            if verdict == 'AC':
                points += group['points']
    response = {'verdict': first_failure or 'AC', 'runtimeMs': runtime}
    if groups is not None:
        response['score'] = {'version': 1, 'points': points, 'groups': outcomes}
    if job['kind'] == 'run':
        response['output'] = output
    return response


if __name__ == '__main__':
    try:
        print(json.dumps(judge()))
    except Exception:
        print(json.dumps({'verdict': 'JUDGE_ERROR'}))
