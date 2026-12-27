#!/usr/bin/env python3
import argparse, json, pathlib, re, sys

UUID=re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", re.I)

def safe_path(root: pathlib.Path, bucket: str, value: str):
    if bucket not in {"project-files","chat-attachments","avatars"}: return None
    if not value or value.startswith("/") or ".." in pathlib.PurePosixPath(value).parts: return None
    candidate=(root / bucket / pathlib.PurePosixPath(value)).resolve()
    expected=(root / bucket).resolve()
    return candidate if candidate == expected or expected in candidate.parents else None

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("journal"); parser.add_argument("--sql-out", required=True); parser.add_argument("--storage-dir")
    parser.add_argument("--storage-prefix", default="", help="Explicit tenant prefix inside a physical Storage archive, e.g. stub/stub")
    args=parser.parse_args()
    rows=[]
    for line in pathlib.Path(args.journal).read_text(encoding="utf-8").splitlines():
        if not line.strip(): continue
        row=json.loads(line)
        if not UUID.match(str(row.get("id", ""))): raise SystemExit("invalid tombstone id")
        rows.append(row)
    payload=json.dumps(rows, ensure_ascii=False, separators=(",",":"))
    delimiter="$vizium_tombstones$"
    if delimiter in payload: raise SystemExit("invalid tombstone payload")
    pathlib.Path(args.sql_out).write_text(
        "BEGIN;\nSELECT public.reapply_deletion_tombstones("+delimiter+payload+delimiter+"::jsonb);\nCOMMIT;\n",
        encoding="utf-8",
    )
    removed=0
    if args.storage_dir:
        archive_root=pathlib.Path(args.storage_dir).resolve()
        prefix=pathlib.PurePosixPath(args.storage_prefix)
        if prefix.is_absolute() or ".." in prefix.parts or "\\" in args.storage_prefix:
            raise SystemExit("invalid storage prefix")
        root=(archive_root / prefix).resolve()
        if root != archive_root and archive_root not in root.parents:
            raise SystemExit("storage prefix escapes archive")
        if not root.is_dir(): raise SystemExit("storage root missing")
        for row in rows:
            uid=str(row.get("storage_prefix_user_id") or "")
            if uid and UUID.match(uid):
                for bucket in ("project-files","chat-attachments","avatars"):
                    path=safe_path(root,bucket,uid)
                    if path and path.exists():
                        import shutil; shutil.rmtree(path); removed+=1
            for item in row.get("storage_objects") or []:
                path=safe_path(root,str(item.get("bucket") or ""),str(item.get("path") or ""))
                if path and path.is_file(): path.unlink(); removed+=1
                elif path and path.is_dir():
                    # The file backend stores each logical object as a directory
                    # containing its immutable Storage version files.
                    import shutil; shutil.rmtree(path); removed+=1
    print(f"TOMBSTONE_PREPARED rows={len(rows)} storage_removed={removed}")

if __name__ == "__main__": main()
