#!/usr/bin/env python3
"""Offline self-test for the user-deletion orphan repair. No production calls."""

from __future__ import annotations

import copy
import importlib.util
import io
import os
import re
import stat
import sys
import tempfile
import time
from contextlib import redirect_stdout
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODULE_PATH = HERE / "user-deletion-orphan-repair.py"

spec = importlib.util.spec_from_file_location("user_deletion_orphan_repair", MODULE_PATH)
mod = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = mod
spec.loader.exec_module(mod)

SHA = "a" * 40
NOW = 1_800_000_000
GUARD = "ab" * 32
PUBLIC = "cd" * 32
FAILURES = []


def fail(code: str) -> None:
    FAILURES.append(code)


def v4(number: int) -> str:
    return f"00000000-0000-4000-8000-{number:012x}"


def v5(number: int) -> str:
    return f"00000000-0000-5000-8000-{number:012x}"


def make_obj(name: str, ident: str, age: int = 30_000, referenced: bool = False, metadata: str = "{}") -> dict:
    return {
        "id": ident,
        "name": name,
        "created_at": NOW - age,
        "updated_at": NOW - age,
        "created_age": age,
        "updated_age": age,
        "metadata": metadata,
        "version": "",
        "referenced": referenced,
    }


def base_world() -> dict:
    objects = []
    number = 1
    layout = ((v4(1), "project-files", 6), (v4(2), "avatars", 5), (v4(3), "chat-attachments", 5))
    for prefix, bucket, count in layout:
        for index in range(count):
            objects.append(make_obj(f"{prefix}/{bucket}/file-{index}.bin", v4(100 + number)))
            number += 1
    linked = v4(50)
    for index in range(23):
        objects.append(make_obj(f"{linked}/project-files/keep-{index}.bin", v4(300 + index)))
    objects.append(make_obj(f"jobs/{v4(80)}/{v4(81)}", v4(90), age=10))
    return {
        "objects": objects,
        "archive_ids": {linked},
        "object_count": len(objects),
        "guard_fingerprint": GUARD,
        "public_write_fingerprint": PUBLIC,
    }


def clone(world: dict) -> dict:
    return {
        "objects": copy.deepcopy(world["objects"]),
        "archive_ids": set(world["archive_ids"]),
        "object_count": world["object_count"],
        "guard_fingerprint": world["guard_fingerprint"],
        "public_write_fingerprint": world["public_write_fingerprint"],
    }


class Store:
    def __init__(self, world: dict):
        self.world = clone(world)

    def read_twice(self):
        return clone(self.world), clone(self.world)

    def remove_exact(self, name: str) -> None:
        self.world["objects"] = [obj for obj in self.world["objects"] if obj["name"] != name]
        self.world["object_count"] = len(self.world["objects"])


class Storage:
    def __init__(self, store: Store, fail_at: int | None = None, extra: bool = False):
        self.store = store
        self.fail_at = fail_at
        self.extra = extra
        self.calls: list[str] = []

    def delete_exact(self, name: str) -> str:
        self.calls.append(name)
        if self.fail_at is not None and len(self.calls) == self.fail_at:
            raise RuntimeError("storage")
        self.store.remove_exact(name)
        if self.extra:
            spare = next((
                obj["name"] for obj in self.store.world["objects"]
                if "/keep-" not in obj["name"] and not obj["name"].startswith("jobs/")
            ), "")
            if spare:
                self.store.remove_exact(spare)
        return "one"


class Mem:
    def __init__(self):
        self.nodes: dict[str, dict] = {}

    def __call__(self, argv, input_bytes=None):
        command = argv[0]
        if command == "test" and argv[1] == "-L":
            node = self.nodes.get(argv[2])
            return self._proc(0 if node and node["type"] == "link" else 1)
        if command == "test" and argv[1] == "-d":
            node = self.nodes.get(argv[2])
            return self._proc(0 if node and node["type"] == "dir" else 1)
        if command == "test" and argv[1] == "-f":
            node = self.nodes.get(argv[2])
            return self._proc(0 if node and node["type"] == "file" else 1)
        if command == "install" and argv[1] == "-d":
            self.nodes[argv[-1]] = {"type": "dir", "mode": 0o700, "uid": 0}
            return self._proc(0)
        if command == "install":
            stage, dest = argv[-2], argv[-1]
            with open(stage, "rb") as handle:
                data = handle.read()
            self.nodes[dest] = {"type": "file", "mode": 0o400, "uid": 0, "data": data, "mtime": int(time.time())}
            return self._proc(0)
        if command == "stat":
            node = self.nodes.get(argv[-1])
            if not node or node["type"] != "file":
                return self._proc(1)
            mode = format(node["mode"] & 0o777, "o")
            return self._proc(0, f"{mode} {node['uid']} {node['mtime']}\n".encode())
        if command == "cat":
            node = self.nodes.get(argv[-1])
            if not node or node["type"] != "file":
                return self._proc(1)
            return self._proc(0, node["data"])
        if command == "rm":
            self.nodes.pop(argv[-1], None)
            return self._proc(0)
        return self._proc(1)

    @staticmethod
    def _proc(code: int, out: bytes = b""):
        class Proc:
            def __init__(self):
                self.returncode = code
                self.stdout = out
                self.stderr = b""
        return Proc()


def apply(world: dict, **kwargs):
    store = kwargs.pop("store", None) or Store(world)
    storage = kwargs.pop("storage", None) or Storage(store)
    ledger = kwargs.pop("ledger", None) or mod.MemoryLedger()
    use_state_att = kwargs.pop("use_state_att", True)
    passed_att = kwargs.pop("passed_att", None)
    state = {"att": kwargs.pop("att", None), "opens": 0, "gates": 0, "flows": 0}
    if state["att"] is None and use_state_att:
        state["att"] = mod.build_attestation(mod.classify(clone(world)), git_sha=SHA, now=NOW)
    attestation = state["att"] if use_state_att else passed_att
    confirm = kwargs.get("confirm")
    if confirm is None and attestation is not None:
        confirm = mod.confirm_phrase(attestation["candidate_object_count"])
    elif confirm is None:
        confirm = ""

    def consume() -> bool:
        if state["att"] is None:
            return False
        state["att"] = None
        return True

    def open_storage():
        state["opens"] += 1
        return storage

    result = mod.execute_apply(
        confirm=confirm,
        gate=kwargs.get("gate", lambda: True),
        attestation=attestation,
        file_mtime=kwargs.get("file_mtime", NOW),
        git_sha=kwargs.get("git_sha", SHA),
        now=kwargs.get("now", NOW),
        read_twice=store.read_twice,
        open_storage=open_storage,
        consume=consume,
        ledger=ledger,
    )
    return result, storage, store, state


def check_success() -> None:
    world = base_world()
    result, storage, store, state = apply(world)
    if not result.ok or result.deleted != 16 or result.db_writes != 0:
        fail("success")
        return
    names = {obj["name"] for obj in store.world["objects"]}
    if any(name.startswith("jobs/") is False and "/keep-" not in name for name in names):
        fail("success_leftover_orphan")
    if not any(name.startswith("jobs/") for name in names):
        fail("success_jobs_removed")
    if sum(1 for name in names if "/keep-" in name) != 23:
        fail("success_linked_removed")
    if any(name.startswith("jobs/") or "/keep-" in name for name in storage.calls):
        fail("success_deleted_protected")
    if len(storage.calls) != 16:
        fail("success_call_count")
    lines = mod.apply_lines(result)
    if "DB_WRITES=0" not in lines or "ORPHAN_OBJECT_COUNT=0" not in lines or "LINKED_OBJECT_COUNT=23" not in lines:
        fail("success_journal")
    if any(not mod.journal_ok(line) for line in lines):
        fail("success_journal_filter")


def check_set_substitution() -> None:
    world = base_world()
    attestation = mod.build_attestation(mod.classify(world), git_sha=SHA, now=NOW)
    changed = clone(world)
    changed["objects"][0]["metadata"] = "{\"changed\":true}"
    result, storage, _store, state = apply(changed, passed_att=attestation, use_state_att=False)
    if result.ok or result.deleted != 0 or result.reason != "SET_CHANGED" or storage.calls or state["opens"]:
        fail("set_substitution")


def check_new_db_link() -> None:
    good = mod.build_attestation(mod.classify(base_world()), git_sha=SHA, now=NOW)
    world = clone(base_world())
    prefix = world["objects"][0]["name"].split("/", 1)[0]
    world["archive_ids"].add(prefix)
    decision = mod.discover_decision(world, clone(world))
    if decision["ok"]:
        fail("db_link_discover")
    result, storage, _store, state = apply(world, passed_att=good, use_state_att=False)
    if result.ok or result.deleted != 0 or storage.calls or state["opens"]:
        fail("db_link_apply")
    referenced = clone(base_world())
    referenced["objects"][0]["referenced"] = True
    if mod.discover_decision(referenced, clone(referenced))["ok"]:
        fail("db_reference_flag")


def check_young_prefix() -> None:
    good = mod.build_attestation(mod.classify(base_world()), git_sha=SHA, now=NOW)
    world = clone(base_world())
    world["objects"].append(make_obj(f"{v4(9)}/project-files/new.bin", v4(70), age=60))
    world["object_count"] += 1
    decision = mod.discover_decision(world, clone(world))
    if decision["ok"] or decision["reason"] not in {"SET_MISMATCH", "COUNTS", "AGE"}:
        fail("young_discover")
    result, storage, _store, state = apply(world, passed_att=good, use_state_att=False)
    if result.deleted != 0 or storage.calls or state["opens"]:
        fail("young_apply")
    version5 = clone(base_world())
    version5["objects"].append(make_obj(f"{v5(4)}/project-files/new.bin", v4(71)))
    version5["object_count"] += 1
    if mod.discover_decision(version5, clone(version5))["ok"]:
        fail("v5_prefix")


def check_count_changes() -> None:
    good = mod.build_attestation(mod.classify(base_world()), git_sha=SHA, now=NOW)
    linked = clone(base_world())
    prefix = next(iter(linked["archive_ids"]))
    linked["objects"].append(make_obj(f"{prefix}/project-files/keep-extra.bin", v4(72)))
    linked["object_count"] += 1
    result, storage, _store, state = apply(linked, passed_att=good, use_state_att=False)
    if result.ok or result.deleted != 0 or result.reason != "COUNTS" or storage.calls:
        fail("linked_count")
    other = clone(base_world())
    other["objects"].append(make_obj("legacy/file.bin", v4(73)))
    other["object_count"] += 1
    result, storage, _store, state = apply(other, passed_att=good, use_state_att=False)
    if result.ok or result.deleted != 0 or result.reason != "OTHER_PREFIX" or storage.calls:
        fail("other_count")


def check_repeat_apply() -> None:
    world = base_world()
    store = Store(world)
    storage = Storage(store)
    attestation = mod.build_attestation(mod.classify(clone(world)), git_sha=SHA, now=NOW)
    ledger = mod.MemoryLedger()
    state = {"att": attestation}
    phrase = mod.confirm_phrase(attestation["candidate_object_count"])

    def consume() -> bool:
        if state["att"] is None:
            return False
        state["att"] = None
        return True

    first = mod.execute_apply(
        confirm=phrase,
        gate=lambda: True,
        attestation=attestation,
        file_mtime=NOW,
        git_sha=SHA,
        now=NOW,
        read_twice=store.read_twice,
        open_storage=lambda: storage,
        consume=consume,
        ledger=ledger,
    )
    second = mod.execute_apply(
        confirm=phrase,
        gate=lambda: True,
        attestation=state["att"],
        file_mtime=NOW,
        git_sha=SHA,
        now=NOW,
        read_twice=store.read_twice,
        open_storage=lambda: storage,
        consume=consume,
        ledger=ledger,
    )
    if not first.ok or first.deleted != 16 or second.ok or second.deleted != 0 or len(storage.calls) != 16:
        fail("repeat_apply")
    if second.reason != "ATTESTATION_MISSING":
        fail("repeat_reason")


def check_partial_storage() -> None:
    world = base_world()
    store = Store(world)
    storage = Storage(store, fail_at=3)
    attestation = mod.build_attestation(mod.classify(clone(world)), git_sha=SHA, now=NOW)
    ledger = mod.MemoryLedger()
    state = {"att": attestation}
    result = mod.execute_apply(
        confirm=mod.confirm_phrase(16),
        gate=lambda: True,
        attestation=attestation,
        file_mtime=NOW,
        git_sha=SHA,
        now=NOW,
        read_twice=store.read_twice,
        open_storage=lambda: storage,
        consume=lambda: state.update(att=None) or True,
        ledger=ledger,
    )
    if result.ok or result.deleted != 2 or result.reason != "STORAGE_FAILED" or len(storage.calls) != 3:
        fail("partial_storage")
    decision = mod.discover_decision(store.world, clone(store.world))
    if not decision["ok"] or decision["found"]["candidate_object_count"] != 14 or len(storage.calls) != 3:
        fail("partial_rediscover")
    lines = mod.apply_lines(result)
    if "ORPHAN_REPAIR_PARTIAL" not in lines or "ORPHAN_REPAIR_REDISCOVER" not in lines or "DELETED_COUNT=2" not in lines:
        fail("partial_journal")
    again = mod.execute_apply(
        confirm=mod.confirm_phrase(16),
        gate=lambda: True,
        attestation=state["att"],
        file_mtime=NOW,
        git_sha=SHA,
        now=NOW,
        read_twice=store.read_twice,
        open_storage=lambda: storage,
        consume=lambda: False,
        ledger=ledger,
    )
    if again.deleted != 0 or again.reason != "ATTESTATION_MISSING" or len(storage.calls) != 3:
        fail("partial_no_retry")


def _apply_once(store, storage, attestation, ledger, confirm, *, now, file_mtime, consume):
    return mod.execute_apply(
        confirm=confirm,
        gate=lambda: True,
        attestation=attestation,
        file_mtime=file_mtime,
        git_sha=SHA,
        now=now,
        read_twice=store.read_twice,
        open_storage=lambda: storage,
        consume=consume,
        ledger=ledger,
    )


def check_partial_resume() -> None:
    cases = ((1, 16), (2, 15), (8, 9), (16, 1))
    for fail_at, remaining in cases:
        world = base_world()
        original_keep = {obj["name"] for obj in world["objects"] if "/keep-" in obj["name"]}
        original_jobs = {obj["name"] for obj in world["objects"] if obj["name"].startswith("jobs/")}
        store = Store(world)
        storage = Storage(store, fail_at=fail_at)
        ledger = mod.MemoryLedger()
        old = mod.build_attestation(mod.classify(clone(world)), git_sha=SHA, now=NOW)
        state = {"att": old}
        stopped = _apply_once(
            store, storage, old, ledger, mod.confirm_phrase(old["candidate_object_count"]),
            now=NOW, file_mtime=NOW, consume=lambda: state.update(att=None) or True,
        )
        deleted = fail_at - 1
        if stopped.ok or stopped.deleted != deleted or stopped.reason != "STORAGE_FAILED" or len(storage.calls) != fail_at:
            fail(f"resume_stop_{remaining}")
            continue
        calls_before = len(storage.calls)
        decision = mod.discover_decision(store.world, clone(store.world))
        if len(storage.calls) != calls_before or not decision["attest"]:
            fail(f"resume_discover_{remaining}")
            continue
        live = decision["found"]
        if live["orphan_object_count"] != remaining or live["candidate_object_count"] != remaining:
            fail(f"resume_count_{remaining}")
        if live["linked_object_count"] != 23 or live["other_prefixes"] != {"jobs"} or live["other_prefix_count"] != 1:
            fail(f"resume_guards_{remaining}")
        fresh = mod.build_attestation(mod.classify(store.world), git_sha=SHA, now=NOW + 10)
        if fresh["set_hash"] != live["set_hash"] or fresh["created_at"] == old["created_at"]:
            fail(f"resume_fresh_{remaining}")
        if remaining == 16 and fresh["set_hash"] != old["set_hash"]:
            fail(f"resume_same_set_{remaining}")
        if remaining != 16 and fresh["set_hash"] == old["set_hash"]:
            fail(f"resume_reused_set_{remaining}")
        phrase = mod.confirm_phrase(remaining)
        if phrase != f"ПОДТВЕРЖДАЮ УДАЛЕНИЕ {remaining} БЕСХОЗНЫХ ОБЪЕКТОВ":
            fail(f"resume_phrase_{remaining}")
        replay = _apply_once(
            store, storage, old, ledger, mod.confirm_phrase(old["candidate_object_count"]),
            now=NOW + 10, file_mtime=NOW, consume=lambda: False,
        )
        if replay.reason != "ATTESTATION_USED" or replay.deleted != 0 or len(storage.calls) != calls_before:
            fail(f"resume_old_attestation_{remaining}")
        wrong_count = 15 if remaining == 16 else 16
        wrong = _apply_once(
            store, storage, fresh, mod.MemoryLedger(), mod.confirm_phrase(wrong_count),
            now=NOW + 10, file_mtime=NOW + 10, consume=lambda: False,
        )
        if wrong.reason != "CONFIRM_REJECTED" or wrong.deleted != 0 or len(storage.calls) != calls_before:
            fail(f"resume_old_phrase_{remaining}")
        if remaining != 16:
            stale = dict(old)
            stale["created_at"] = NOW + 10
            stale_result = _apply_once(
                store, storage, stale, mod.MemoryLedger(), mod.confirm_phrase(16),
                now=NOW + 10, file_mtime=NOW + 10, consume=lambda: False,
            )
            if stale_result.reason != "SET_CHANGED" or stale_result.deleted != 0 or len(storage.calls) != calls_before:
                fail(f"resume_stale_list_{remaining}")
        missing = _apply_once(
            store, storage, None, ledger, phrase,
            now=NOW + 10, file_mtime=None, consume=lambda: False,
        )
        if missing.reason != "ATTESTATION_MISSING" or len(storage.calls) != calls_before:
            fail(f"resume_repeat_{remaining}")
        storage.fail_at = None
        finish_ledger = mod.MemoryLedger()
        done = _apply_once(
            store, storage, fresh, finish_ledger, phrase,
            now=NOW + 10, file_mtime=NOW + 10, consume=lambda: True,
        )
        if not done.ok or done.deleted != remaining or done.db_writes != 0 or done.reason != "APPLY_OK":
            fail(f"resume_finish_{remaining}")
            continue
        again = _apply_once(
            store, storage, fresh, finish_ledger, phrase,
            now=NOW + 10, file_mtime=NOW + 10, consume=lambda: False,
        )
        if again.reason != "ATTESTATION_USED" or again.deleted != 0:
            fail(f"resume_finish_replay_{remaining}")
        final = mod.discover_decision(store.world, clone(store.world))
        found = final["found"]
        names = {obj["name"] for obj in store.world["objects"]}
        if (
            final["reason"] != "NOTHING_TO_APPLY"
            or final["attest"]
            or found["orphan_prefix_count"] != 0
            or found["orphan_object_count"] != 0
            or found["candidate_object_count"] != 0
            or found["linked_object_count"] != 23
            or found["other_prefix_count"] != 1
            or found["other_prefixes"] != {"jobs"}
            or {name for name in names if "/keep-" in name} != original_keep
            or {name for name in names if name.startswith("jobs/")} != original_jobs
            or len(original_keep) != 23
            or len(original_jobs) != 1
            or any(name.startswith("jobs/") or "/keep-" in name for name in storage.calls)
        ):
            fail(f"resume_final_{remaining}")
        lines = mod.discover_lines(final)
        if "ORPHAN_REPAIR_NOTHING_TO_APPLY" not in lines or "ORPHAN_OBJECT_COUNT=0" not in lines:
            fail(f"resume_marker_{remaining}")


def check_ledger_file() -> None:
    with tempfile.TemporaryDirectory() as directory:
        path = os.path.join(directory, "consumed")
        root = mod.LocalRoot(path, os.getuid(), now=lambda: NOW)
        ledger = mod.FileLedger(root)
        ident = ("ab" * 32, NOW)
        if ledger.contains(ident) or not ledger.add(ident) or not ledger.contains(ident) or ledger.add(ident):
            fail("ledger_roundtrip")
            return
        durable = mod.FileLedger(mod.LocalRoot(path, os.getuid(), now=lambda: NOW + mod.ATTESTATION_MAX_AGE_SECONDS + 5))
        if not durable.contains(ident):
            fail("ledger_no_ttl")
        os.chmod(path, 0o644)
        try:
            durable.contains(ident)
            fail("ledger_mode")
        except mod.RepairError as error:
            if error.reason != "LEDGER_UNREADABLE":
                fail("ledger_mode")


def check_extra_delete_stops() -> None:
    world = base_world()
    store = Store(world)
    storage = Storage(store, extra=True)
    result, storage, _store, _state = apply(world, store=store, storage=storage)
    if result.ok or len(storage.calls) != 1 or result.deleted != 2:
        fail("extra_delete")


def check_refusals_do_not_open_storage() -> None:
    world = base_world()
    result, storage, _store, state = apply(world, confirm=mod.confirm_phrase(16) + " ")
    if result.deleted != 0 or state["opens"] or result.reason != "CONFIRM_REJECTED":
        fail("confirm")
    result, storage, _store, state = apply(world, gate=lambda: False)
    if result.deleted != 0 or state["opens"] or result.reason != "GATE":
        fail("gate")
    left = base_world()
    right = clone(left)
    right["objects"][0]["metadata"] = "{\"other\":true}"
    if mod.discover_decision(left, right)["reason"] != "READS_DIFFER":
        fail("reads_differ")


def check_attestation_file() -> None:
    found = mod.classify(base_world())
    payload = mod.build_attestation(found, git_sha=SHA, now=NOW)
    raw = mod.json.dumps(payload, sort_keys=True)
    if mod.UUID_ANY.search(raw) or "/" in raw or "@" in raw:
        fail("attestation_leak")
    with tempfile.TemporaryDirectory() as directory:
        path = os.path.join(directory, "attestation")
        root = mod.LocalRoot(path, os.getuid(), now=lambda: NOW)
        encoded = (raw + "\n").encode()
        if not root.publish(encoded):
            fail("local_publish")
            return
        info = os.lstat(path)
        if stat.S_IMODE(info.st_mode) != 0o400:
            fail("local_mode")
        os.utime(path, (NOW, NOW))
        kind, body, mtime = root.read()
        if kind != "ok" or body != encoded or mtime != NOW:
            fail("local_read")
        os.chmod(path, 0o644)
        if root.read()[0] != "ATTESTATION_MODE":
            fail("local_loose_mode")
        os.chmod(path, 0o400)
        link = os.path.join(directory, "link")
        os.symlink(path, link)
        if mod.LocalRoot(link, os.getuid()).publish(b"nope"):
            fail("symlink_publish")
        expired = mod.LocalRoot(path, os.getuid(), now=lambda: NOW + mod.ATTESTATION_MAX_AGE_SECONDS + 5)
        if expired.read()[0] != "ATTESTATION_EXPIRED":
            fail("local_expired")
    mem = Mem()
    dest = "/var/lib/vizium/user-deletion-orphan-repair.attestation"
    command = mod.CommandRoot(mem, dest, expected_uid=0)
    if not command.publish(encoded):
        fail("command_publish")
    else:
        kind, body, _mtime = command.read()
        node = mem.nodes[dest]
        if kind != "ok" or body != encoded or node["mode"] != 0o400 or node["uid"] != 0:
            fail("command_mode")
        if not command.remove() or dest in mem.nodes:
            fail("command_remove")
    mem.nodes[dest] = {"type": "link", "mode": 0o777, "uid": 0}
    if command.publish(encoded):
        fail("command_symlink")


def check_static_contract() -> None:
    workflow = (ROOT / ".github/workflows/user-deletion-orphan-repair.yml").read_text()
    shell = (HERE / "user-deletion-orphan-repair.sh").read_text()
    sql = (HERE / "user-deletion-orphan-repair.sql").read_text()
    source = MODULE_PATH.read_text()
    if "workflow_dispatch:" not in workflow or "push:" in workflow or "pull_request:" in workflow or "schedule:" in workflow:
        fail("dispatch_only")
    if "discover-dry-run" not in workflow or "\n          - apply\n" not in workflow:
        fail("phases")
    if "contents: read" not in workflow or "actions: read" in workflow or "actions: write" in workflow:
        fail("permissions")
    if "contents: write" in workflow or "actions: write" in workflow or "id-token:" in workflow:
        fail("permissions_wide")
    if "group: vizium-production-change" not in workflow or "cancel-in-progress: false" not in workflow:
        fail("concurrency")
    if "github.ref != 'refs/heads/main'" not in workflow or "refs/heads/main" not in shell:
        fail("main_only")
    bodies = []
    lines = workflow.splitlines()
    for index, line in enumerate(lines):
        match = re.match(r"^(\s*)run:\s*(.*)$", line)
        if not match:
            continue
        indent = len(match.group(1))
        rest = match.group(2).strip()
        if rest == "|":
            block = []
            for nxt in lines[index + 1:]:
                if nxt.strip() and len(nxt) - len(nxt.lstrip(" ")) <= indent:
                    break
                block.append(nxt)
            bodies.append("\n".join(block))
        else:
            bodies.append(rest)
    if not bodies or any("${{" in body or "github.event" in body for body in bodies):
        fail("run_interpolation")
    if "ORPHAN_REPAIR_PHASE: ${{ github.event.inputs.phase }}" not in workflow:
        fail("phase_env")
    if "ORPHAN_REPAIR_CONFIRM: ${{ github.event.inputs.confirm }}" not in workflow:
        fail("confirm_env")
    if "УДАЛЕНИЕ 16" in source or "EXPECTED_CANDIDATE_OBJECTS" in source or "CONFIRM_PHRASE" in source:
        fail("hardcoded_count")
    if mod.CONFIRM_WORDING not in source or mod.CONFIRM_WORDING in workflow or mod.CONFIRM_WORDING in shell:
        fail("phrase_location")
    if "set -euo pipefail" not in shell or re.search(r"^\s*set\s+.*-x", shell, re.M):
        fail("shell_flags")
    run_source = source.split("def run(", 1)[1]
    if not (
        run_source.find("confirm_count(") < run_source.find("gate_is_paused()")
        < run_source.find("production_psql")
    ):
        fail("gate_order")
    if "vps-telegram-outbound-gate.py" not in source:
        fail("gate_script")
    if "ORPHAN_REPAIR_CONFIRM" in shell or "echo " in shell:
        fail("shell_echo")
    banned = ("api.telegram.org", "sendMessage", "setWebhook", "smtp", "SMTP", "eval(", "curl ", "wget ")
    combined = "\n".join((workflow, shell, sql, source))
    if any(token in combined for token in banned):
        fail("banned_token")
    if "SUPABASE_SERVICE_ROLE_KEY" in workflow or "SUPABASE_SERVICE_ROLE_KEY" in shell:
        fail("key_in_workflow")
    if re.search(r"\b(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|COPY|EXECUTE|CALL)\b", sql, re.I):
        fail("sql_write")
    if "bucket_id = 'deletion-archive'" not in sql or "deletion_archives" not in sql:
        fail("sql_scope")
    if "actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09" not in workflow:
        fail("checkout_pin")
    deploy = (ROOT / ".github/workflows/deploy-ui.yml").read_text()
    if ".github/scripts/**" in deploy or "user-deletion-orphan-repair" in deploy:
        fail("deploy_path")
    if "github_runs" in source or "api.github.com" in source or "actions: read" in workflow:
        fail("github_api")
    if "PRODUCTION_CONCURRENCY_SERIALIZED_OK" not in workflow:
        fail("concurrency_marker")
    if workflow.find("PRODUCTION_CONCURRENCY_SERIALIZED_OK") > workflow.find("ORPHAN_REPAIR_REF_REJECTED"):
        fail("concurrency_first")
    if "actions: write" in workflow or "id-token:" in workflow:
        fail("permissions_extra")
    if mod.resolve_attestation_path({"GITHUB_ACTIONS": "true", "ORPHAN_REPAIR_ATTESTATION": "/tmp/other"}) != mod.FIXED_ATTESTATION_PATH:
        fail("path_lock")
    if mod.resolve_ledger_path({"GITHUB_ACTIONS": "true", "ORPHAN_REPAIR_LEDGER": "/tmp/other"}) != mod.FIXED_LEDGER_PATH:
        fail("ledger_path_lock")
    discover_source = source.split("if phase == PHASE_DISCOVER:", 1)[1].split("kind, body, mtime", 1)[0]
    if discover_source.find('decision.get("attest")') < 0 or discover_source.find('decision.get("attest")') > discover_source.find("build_attestation"):
        fail("discover_order")
    try:
        with redirect_stdout(io.StringIO()):
            mod.emit([f"REASON={v4(1)}"])
        fail("uuid_journal")
    except mod.RepairError:
        pass


REQUIRED_CONCURRENCY = (
    "deploy-ui.yml",
    "program10-ops.yml",
    "db-backup.yml",
    "backup-systemd-setup.yml",
    "apply-clamav.yml",
    "apply-rls-lock.yml",
    "user-deletion-orphan-repair.yml",
)
CONCURRENCY_GROUP = "vizium-production-change"
WRITE_SQL = re.compile(r"(?<![\w-])(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|COPY|EXECUTE|CALL)(?![\w-])", re.I)
SSH_CMD = re.compile(r"\b(ssh|scp)\b")
DOCKER_MUTATE = re.compile(
    r"\bdocker(?:-compose)?\s+(?:restart|stop|rm|kill|compose)\b"
    r"|\bsystemctl\s+(?:restart|stop|start|reload|kill)\b"
    r"|\bnginx\s+-s\s+reload\b",
    re.I,
)
DOCKER_EXEC_RM = re.compile(r"\bdocker\s+exec\b[^\n]*\brm\b", re.I)
STORAGE_API = re.compile(r"storage/v1/object")
DOCKER_RUN = re.compile(r"\bdocker\s+run\b")
CHOWN_RUN = re.compile(
    r"docker run --rm -v \"\$ws\":/ws alpine:3\.20 \\\n\s*chown -R \"\$\(id -u\):\$\(id -g\)\" /ws"
)
SCRIPT_REF = re.compile(r"(?:bash|python3|sh)\s+([A-Za-z0-9_./-]+\.(?:sh|py))\b")


def parse_workflow(text: str) -> dict:
    if "\t" in text:
        raise ValueError("tab")
    lines = text.splitlines()
    group = None
    cancel = None
    saw = False
    self_hosted = False
    bodies: list[str] = []
    index = 0
    while index < len(lines):
        raw = lines[index]
        if not raw.strip() or raw.lstrip().startswith("#"):
            index += 1
            continue
        if not raw.startswith(" ") and raw.strip() == "concurrency:":
            if saw:
                raise ValueError("concurrency")
            saw = True
            index += 1
            while index < len(lines):
                child = lines[index]
                if not child.strip() or child.lstrip().startswith("#"):
                    index += 1
                    continue
                if not child.startswith(" "):
                    break
                item = child.strip()
                if item.startswith("group:"):
                    if group is not None:
                        raise ValueError("group")
                    group = item.split(":", 1)[1].strip()
                    if not re.fullmatch(r"[A-Za-z0-9_.-]+", group):
                        raise ValueError("group")
                elif item.startswith("cancel-in-progress:"):
                    if cancel is not None:
                        raise ValueError("cancel")
                    value = item.split(":", 1)[1].strip()
                    if value not in {"true", "false"}:
                        raise ValueError("cancel")
                    cancel = value == "true"
                else:
                    raise ValueError("concurrency-key")
                index += 1
            continue
        stripped = raw.strip()
        if stripped.startswith("runs-on:"):
            value = stripped.split(":", 1)[1].strip()
            if value == "":
                index += 1
                extra = []
                while index < len(lines):
                    nxt = lines[index]
                    if not nxt.strip() or nxt.lstrip().startswith("#"):
                        index += 1
                        continue
                    if not nxt.startswith(" ") or not nxt.strip().startswith("-"):
                        break
                    extra.append(nxt.strip())
                    index += 1
                if any("self-hosted" in item for item in extra):
                    self_hosted = True
                continue
            if "self-hosted" in value:
                self_hosted = True
            index += 1
            continue
        match = re.match(r"^(\s*)(?:-\s+)?run:\s*(.*)$", raw)
        if match:
            indent = len(match.group(1))
            rest = match.group(2).strip()
            if rest in {"|", "|-", "|+"}:
                block = []
                index += 1
                while index < len(lines):
                    nxt = lines[index]
                    if nxt.strip() and len(nxt) - len(nxt.lstrip(" ")) <= indent:
                        break
                    block.append(nxt)
                    index += 1
                bodies.append("\n".join(block))
                continue
            if rest.startswith(">"):
                raise ValueError("fold")
            bodies.append(rest)
            index += 1
            continue
        index += 1
    return {
        "group": group,
        "cancel": cancel,
        "has_concurrency": saw,
        "self_hosted": self_hosted,
        "bodies": bodies,
    }


def _followed_text(root: Path, bodies: list[str]) -> str:
    chunks = list(bodies)
    seen: set[Path] = set()
    base = root.resolve()
    for body in list(chunks):
        for rel in SCRIPT_REF.findall(body):
            if rel.startswith("/") or ".." in Path(rel).parts:
                raise ValueError("script")
            path = (base / rel).resolve()
            if path != base and base not in path.parents:
                raise ValueError("script")
            if not path.is_file() or path in seen:
                continue
            seen.add(path)
            chunks.append(path.read_text())
    return "\n".join(chunks)


def production_mutating(text: str) -> bool:
    without_chown = CHOWN_RUN.sub("", text)
    if DOCKER_RUN.search(without_chown):
        return True
    return bool(
        WRITE_SQL.search(text)
        or SSH_CMD.search(text)
        or DOCKER_MUTATE.search(text)
        or DOCKER_EXEC_RM.search(text)
        or STORAGE_API.search(text)
    )


def production_concurrency_problems(workflow_dir: Path, root: Path) -> list[str]:
    """Merge gate: required workflows share one group; other mutating runners must too."""
    problems: list[str] = []
    parsed_files: dict[str, dict] = {}
    if not workflow_dir.is_dir():
        return ["missing-dir"]
    for path in sorted(workflow_dir.glob("*.yml")):
        try:
            parsed = parse_workflow(path.read_text())
            parsed["text"] = _followed_text(root, parsed["bodies"])
        except (OSError, UnicodeError, ValueError):
            problems.append(f"unreadable:{path.name}")
            continue
        parsed_files[path.name] = parsed
    for name in REQUIRED_CONCURRENCY:
        parsed = parsed_files.get(name)
        if parsed is None:
            problems.append(f"missing:{name}")
            continue
        if not parsed["self_hosted"]:
            problems.append(f"runner:{name}")
        if not parsed["has_concurrency"] or parsed["group"] != CONCURRENCY_GROUP or parsed["cancel"] is not False:
            problems.append(f"group:{name}")
    for name, parsed in parsed_files.items():
        if not parsed["self_hosted"]:
            continue
        if parsed["has_concurrency"] and parsed["group"] == CONCURRENCY_GROUP and parsed["cancel"] is False:
            continue
        if production_mutating(parsed["text"]):
            problems.append(f"mutating:{name}")
    return problems


def _sample_workflow(group: str | None = CONCURRENCY_GROUP, cancel: str = "false", body: str = "echo ok", runs_on: str = "[self-hosted, linux]") -> str:
    concurrency = ""
    if group is not None:
        concurrency = f"concurrency:\n  group: {group}\n  cancel-in-progress: {cancel}\n"
    return (
        "name: Example\n"
        "on:\n"
        "  workflow_dispatch:\n"
        "permissions:\n"
        "  contents: read\n"
        f"{concurrency}"
        "jobs:\n"
        "  job:\n"
        f"    runs-on: {runs_on}\n"
        "    steps:\n"
        f"      - run: {body}\n"
    )


def _write_required(directory: Path, **overrides: str) -> None:
    for name in REQUIRED_CONCURRENCY:
        (directory / name).write_text(overrides.get(name, _sample_workflow()))


def check_production_concurrency() -> None:
    real = production_concurrency_problems(ROOT / ".github/workflows", ROOT)
    if real:
        fail("concurrency_real")
    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        _write_required(directory)
        (directory / "read-only.yml").write_text(_sample_workflow(group=None, body="docker ps"))
        if production_concurrency_problems(directory, directory):
            fail("concurrency_match")
        _write_required(directory, **{"deploy-ui.yml": _sample_workflow(group="other-group")})
        if not any(item == "group:deploy-ui.yml" for item in production_concurrency_problems(directory, directory)):
            fail("concurrency_other_group")
        _write_required(directory, **{"program10-ops.yml": _sample_workflow(group=None)})
        if not any(item == "group:program10-ops.yml" for item in production_concurrency_problems(directory, directory)):
            fail("concurrency_missing")
        _write_required(directory, **{"db-backup.yml": _sample_workflow(cancel="true")})
        if not any(item == "group:db-backup.yml" for item in production_concurrency_problems(directory, directory)):
            fail("concurrency_cancel")
        _write_required(directory)
        (directory / "apply-clamav.yml").unlink()
        if not any(item == "missing:apply-clamav.yml" for item in production_concurrency_problems(directory, directory)):
            fail("concurrency_absent")
        _write_required(directory)
        (directory / "surprise.yml").write_text(_sample_workflow(group=None, body="docker restart supabase-db"))
        if not any(item == "mutating:surprise.yml" for item in production_concurrency_problems(directory, directory)):
            fail("concurrency_unknown")
        (directory / "surprise.yml").unlink()
        (directory / "read-only.yml").write_text(
            _sample_workflow(group=None, body="|\n          docker ps\n          echo ok\n")
        )
        if any(item.startswith("mutating:read-only.yml") for item in production_concurrency_problems(directory, directory)):
            fail("concurrency_readonly")
        _write_required(directory, **{"apply-rls-lock.yml": "concurrency:\n  group: ${{ github.workflow }}\n  cancel-in-progress: false\njobs:\n  job:\n    runs-on: [self-hosted, linux]\n    steps:\n      - run: echo ok\n"})
        if not any(item == "unreadable:apply-rls-lock.yml" for item in production_concurrency_problems(directory, directory)):
            fail("concurrency_unreadable")


def main() -> int:
    check_success()
    check_set_substitution()
    check_new_db_link()
    check_young_prefix()
    check_count_changes()
    check_repeat_apply()
    check_partial_storage()
    check_partial_resume()
    check_ledger_file()
    check_extra_delete_stops()
    check_refusals_do_not_open_storage()
    check_attestation_file()
    check_static_contract()
    check_production_concurrency()
    if FAILURES:
        print("SELFTEST_FAIL " + ",".join(FAILURES))
        return 1
    print("user-deletion-orphan-repair-selftest OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
