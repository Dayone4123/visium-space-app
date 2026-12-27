#!/usr/bin/env python3
"""Exercise physical Storage tombstone replay; never touches an existing archive."""
import json, pathlib, subprocess, sys, tempfile
script = pathlib.Path(__file__).with_name('reapply-deletion-tombstones.py')
with tempfile.TemporaryDirectory() as work:
    root = pathlib.Path(work)
    storage = root / 'storage'
    bucket = storage / 'stub' / 'stub' / 'project-files'
    deleted = bucket / 'owner' / 'projects' / 'project' / 'v1.pdf'
    retained = bucket / 'owner' / 'projects' / 'project' / 'v2.pdf'
    for obj in (deleted, retained):
        obj.mkdir(parents=True)
        (obj / 'storage-version-id').write_bytes(b'isolated-object')
    journal = root / 'journal.jsonl'
    journal.write_text(json.dumps({'id':'d7100000-0000-4000-8000-000000000004',
        'storage_objects':[{'bucket':'project-files','path':'owner/projects/project/v1.pdf'}]})+'\n')
    command = [sys.executable,str(script),str(journal),'--sql-out',str(root/'replay.sql'),
        '--storage-dir',str(storage),'--storage-prefix','stub/stub']
    subprocess.run(command,check=True)
    assert not deleted.exists() and retained.is_dir()
    subprocess.run(command,check=True)
    assert retained.is_dir()
    bad = subprocess.run(command[:-1]+['../outside'],capture_output=True)
    assert bad.returncode != 0
    assert 'reapply_deletion_tombstones' in (root/'replay.sql').read_text()
print('PHYSICAL_STORAGE_TOMBSTONE_SELFTEST_OK')