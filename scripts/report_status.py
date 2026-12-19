"""Print the updater status line and GitHub annotations. Never changes files or fails the run."""
import json
import os
from pathlib import Path


def summary(health):
    missing = ', '.join(f"{item['date']} {item['game']}" for item in health.get('missingDraws', [])) or 'none'
    conflicts = ', '.join(health.get('conflicts', [])) or 'none'
    notes = '; '.join(health.get('notes', [])) or 'none'
    status = health.get('status', 'unknown')
    line = (f"status={status} mode={health.get('mode', 'unknown')} checkedAt={health.get('checkedAt', 'unknown')} "
            f"missing={missing} conflicts={conflicts} notes={notes}")
    return status, line


def main():
    path = Path('update-status.json')
    if not path.exists():
        print('::warning::update-status.json is missing; the updater has not recorded a status yet.')
        return
    health = json.loads(path.read_text())
    status, line = summary(health)
    print(line)
    step = os.environ.get('RESULTS_STEP', '')
    if step == 'failure':
        print('::error::The result updater step failed; see its log above.')
    elif status != 'ok' or health.get('conflicts'):
        print('::warning::' + line)


if __name__ == '__main__':
    main()
