#!/usr/bin/env python3
"""Static checks and output allow-list for the deletion source audit."""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github/workflows/deletion-file-source-audit.yml"
SQL_PATH = ROOT / ".github/scripts/deletion-file-source-audit.sql"
SHELL_PATH = ROOT / ".github/scripts/deletion-file-source-audit.sh"
ATTEMPT_SQL = ROOT / ".github/scripts/deletion-attempt-audit.sql"
PATH_SQL = ROOT / ".github/scripts/deletion-file-path-audit.sql"

FORBIDDEN = (
    "api.telegram.org",
    "setWebhook",
    "getWebhookInfo",
    "sendMessage",
    "smtp",
    "curl ",
    "wget ",
    "${{",
    "eval ",
    "github.event",
    "secrets.",
    "id-token:",
    "actions: write",
    "upload-artifact",
    "delete_user_securely",
    "claim_telegram_dispatch",
    "mark_telegram_dispatch",
    "client_file_url",
)
WRITE_SQL = re.compile(
    r"(?<![\w-])(INSERT|UPDATE|DELETE|TRUNCATE|DROP|ALTER|CREATE|GRANT|COPY|EXECUTE|CALL)(?![\w-])",
    re.I,
)
UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
ENCODED_RE = re.compile(r"%2e|%2f|%5c|%00|%25", re.I)
CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
UNICODE_SLASH_RE = re.compile("[∕⁄＼／∖]")
COUNT_RE = re.compile(r"^(?:0|[1-9][0-9]{0,6})$")
MARKERS = (
    "/storage/v1/object/public/project-files/",
    "/storage/v1/object/sign/project-files/",
    "/storage/v1/object/authenticated/project-files/",
    "/storage/v1/object/public/chat-attachments/",
    "/storage/v1/object/sign/chat-attachments/",
    "/storage/v1/object/authenticated/chat-attachments/",
)
ENUMS = {"file_lifecycle": frozenset({"pending_deletion", "active", "unrecognized"})}
BITS = (
    "deletion_request_marker_present",
    "file_status_allows_approval",
    "original_object_exists",
    "thumbnail_object_exists",
    "url_absolute_url",
    "url_allowed_bucket",
    "url_corresponding_storage_object_exists",
    "url_fragment_present",
    "url_owner_prefix_match",
    "url_parser_accepts_for_project_deletion",
    "url_parser_produces_user_archive_object",
    "url_project_prefix_match",
    "url_query_present",
    "url_trusted_storage_marker",
    "url_value_present",
)
COUNTS = (
    "attachment_accept",
    "attachment_ignore",
    "attachment_reject",
    "cover_accept",
    "cover_ignore",
    "cover_reject",
    "existing_reference_count",
    "image_accept",
    "image_ignore",
    "image_reject",
    "invalid_or_unparseable_reference_count",
    "listing_accept",
    "listing_ignore",
    "listing_reject",
    "missing_reference_count",
    "parsed_reference_count",
    "questionnaire_1_accept",
    "questionnaire_1_ignore",
    "questionnaire_1_reject",
    "questionnaire_2_accept",
    "questionnaire_2_ignore",
    "questionnaire_2_reject",
    "referenced_from_files_url",
    "referenced_from_other_fields",
    "referenced_from_storage_path",
    "referenced_from_thumbnail",
    "storage_path_accept",
    "storage_path_ignore",
    "storage_path_reject",
    "thumbnail_accept",
    "thumbnail_ignore",
    "thumbnail_reject",
    "url_accept",
    "url_ignore",
    "url_reject",
)
KEYS = ("file_lifecycle",) + BITS + COUNTS
OUTPUT_REJECTED = "FILE_SOURCE_AUDIT_OUTPUT_REJECTED"
NO_CANDIDATE = "FILE_SOURCE_AUDIT_NO_CANDIDATE"
AMBIGUOUS = "FILE_SOURCE_AUDIT_AMBIGUOUS"
SOURCES = (
    "attachment",
    "cover",
    "image",
    "listing",
    "questionnaire_1",
    "questionnaire_2",
    "storage_path",
    "thumbnail",
    "url",
)
PROJECT = "11111111-1111-4111-8111-11111111abcd"
CLIENT = "22222222-2222-4222-8222-22222222abcd"
DESIGNER = "33333333-3333-4333-8333-33333333abcd"
UPLOADER = "44444444-4444-4444-8444-44444444abcd"
SENDER = "55555555-5555-4555-8555-55555555abcd"
OTHER_USER = "1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1aabcd"
EXTRA_PROJECT = "18181818-1818-4818-8818-18181818abcd"
UNRELATED = "19191919-1919-4919-8919-19191919abcd"
FILE = "12121212-1212-4212-8212-12121212abcd"
EXTRA_FILE = "12121212-1212-4212-8212-12121212abce"
UNRELATED_FILE = "12121212-1212-4212-8212-12121212abcf"
REQUEST = "13131313-1313-4313-8313-13131313abcd"
CLIENT_REQUEST = "14141414-1414-4414-8414-14141414abcd"
JOB = "15151515-1515-4515-8515-15151515abcd"
AUDIT = "16161616-1616-4616-8616-16161616abcd"
REQUESTER = "17171717-1717-4717-8717-17171717abcd"
GOOD = f"{CLIENT}/projects/{PROJECT}/VISUALIZATIONS/stamp_file.png"
PUBLIC = "https://api.example.test/storage/v1/object/public/project-files/" + GOOD
LEAK_TOKENS = (
    PROJECT,
    CLIENT,
    DESIGNER,
    UPLOADER,
    SENDER,
    OTHER_USER,
    EXTRA_PROJECT,
    UNRELATED,
    FILE,
    EXTRA_FILE,
    UNRELATED_FILE,
    REQUEST,
    CLIENT_REQUEST,
    JOB,
    AUDIT,
    REQUESTER,
    "stamp_file",
    "VISUALIZATIONS",
    "example.test",
    "https://",
    "project-files",
    "NOT_A_STATUS",
    "@",
    "eyJ",
)


def fail(message: str) -> None:
    raise SystemExit(message)


def split_part(value: str, index: int) -> str:
    parts = value.split("/")
    if index < 1 or index > len(parts):
        return ""
    return parts[index - 1]


def file_key_of(raw: str) -> str:
    stripped = re.sub(r"^/+", "", raw)
    prefix = "project-files/"
    if stripped.startswith(prefix):
        return stripped[len(prefix):]
    return stripped


def project_verdict(raw: str | None, allowed: set[str]) -> tuple[str, str]:
    trimmed = "" if raw is None else str(raw).strip()
    if trimmed == "":
        return "ignore", ""
    if (
        CONTROL_RE.search(trimmed)
        or UNICODE_SLASH_RE.search(trimmed)
        or ENCODED_RE.search(trimmed)
        or "\\" in trimmed
    ):
        return "reject", ""
    marker = None
    path = trimmed
    if re.match(r"(?i)^https?://", trimmed):
        for item in MARKERS:
            if item in trimmed:
                marker = item
                break
        if marker is None:
            return "ignore", ""
        rest = trimmed[trimmed.find(marker) + len(marker):]
        path = rest.split("?", 1)[0].split("#", 1)[0].strip()
    elif "/" not in trimmed:
        return "ignore", ""
    elif re.search(r"[?#]", trimmed):
        return "reject", ""
    if (
        path == ""
        or len(path) > 1024
        or CONTROL_RE.search(path)
        or UNICODE_SLASH_RE.search(path)
        or ENCODED_RE.search(path)
        or re.search(r"\.\.|\\|^/|//", path)
        or re.search(r"[?#]", path)
        or any(seg in ("", ".", "..") for seg in path.split("/"))
        or split_part(path, 2) not in ("projects", "chat")
        or split_part(path, 2) == "legal"
        or split_part(path, 3) != PROJECT
        or split_part(path, 4) == ""
        or UUID_RE.fullmatch(split_part(path, 1)) is None
        or split_part(path, 1).lower() not in allowed
    ):
        return "reject", path
    return "accept", path


def user_key_of(raw: str | None) -> str:
    if not raw:
        return ""
    if "/" in raw and not re.match(r"(?i)^https?:", raw):
        return re.sub(r"^project-files/", "", raw, count=1)
    marker = "/project-files/"
    if marker not in raw:
        return ""
    extracted = raw[raw.find(marker) + len(marker):].split("?", 1)[0]
    if extracted == "":
        return ""
    if "%" in re.sub(r"%[0-9A-Fa-f]{2}", "", extracted):
        return ""
    return extracted


def archive_key(raw: str, bucket: str) -> str:
    if not raw:
        return ""
    if "/" in raw and not re.match(r"(?i)^https?:", raw):
        prefix = bucket + "/"
        if raw.startswith(prefix):
            return raw[len(prefix):]
        return raw
    marker = f"/{bucket}/"
    if marker not in raw:
        return ""
    extracted = raw[raw.find(marker) + len(marker):].split("?", 1)[0]
    if extracted == "":
        return ""
    if "%" in re.sub(r"%[0-9A-Fa-f]{2}", "", extracted):
        return ""
    return extracted


def marker_of(trimmed: str) -> str | None:
    if re.match(r"(?i)^https?://", trimmed) is None:
        return None
    for item in MARKERS:
        if item in trimmed:
            return item
    return None


def struct_and_bucket(raw: str | None) -> tuple[str, str, str | None]:
    text = "" if raw is None else str(raw)
    trimmed = text.strip()
    marker = marker_of(trimmed)
    if marker is not None:
        dup_source = trimmed[trimmed.find(marker) + len(marker):].split("?", 1)[0].split("#", 1)[0].strip()
    else:
        dup_source = re.sub(r"^/+", "", trimmed)
    norm = dup_source
    if re.match(r"(?i)^project-files/", norm):
        norm = norm[len("project-files/"):]
    elif re.match(r"(?i)^chat-attachments/", norm):
        norm = norm[len("chat-attachments/"):]
    allowed_bucket = "1" if marker is not None or split_part(norm, 2) in ("projects", "chat") else "0"
    struct_key = dup_source if marker is not None else file_key_of(text)
    return struct_key, allowed_bucket, marker


def object_exists(raw: str | None, objects: set[tuple[str, str]], allowed: set[str], include_file_key: bool) -> str:
    text = "" if raw is None else str(raw)
    verdict, path = project_verdict(raw, allowed)
    user_key = user_key_of(text)
    probes: list[tuple[str, str]] = []
    if include_file_key and file_key_of(text):
        probes.append(("project-files", file_key_of(text)))
    if verdict == "accept" and split_part(path, 2) == "projects":
        probes.append(("project-files", path))
    if verdict == "accept" and split_part(path, 2) == "chat":
        probes.append(("chat-attachments", path))
    if user_key:
        probes.append(("project-files", user_key))
    return "1" if any(probe in objects for probe in probes) else "0"


def url_bits(raw: str | None, objects: set[tuple[str, str]], allowed: set[str]) -> dict[str, str]:
    text = "" if raw is None else str(raw)
    trimmed = text.strip()
    struct_key, allowed_bucket, marker = struct_and_bucket(raw)
    owner = split_part(struct_key, 1)
    verdict, _path = project_verdict(raw, allowed)
    return {
        "url_value_present": "1" if trimmed else "0",
        "url_absolute_url": "1" if re.match(r"(?i)^https?://", trimmed) else "0",
        "url_trusted_storage_marker": "1" if marker is not None else "0",
        "url_allowed_bucket": allowed_bucket,
        "url_owner_prefix_match": "1" if struct_key and owner in (CLIENT, DESIGNER) else "0",
        "url_project_prefix_match": "1" if split_part(struct_key, 2) == "projects" and split_part(struct_key, 3) == PROJECT else "0",
        "url_query_present": "1" if "?" in trimmed else "0",
        "url_fragment_present": "1" if "#" in trimmed else "0",
        "url_parser_accepts_for_project_deletion": "0" if verdict == "reject" else "1",
        "url_parser_produces_user_archive_object": "1" if user_key_of(text) else "0",
        "url_corresponding_storage_object_exists": object_exists(raw, objects, allowed, False),
    }


def tally(values: list[str | None], allowed: set[str]) -> tuple[int, int, int]:
    accept = ignore = reject = 0
    for raw in values:
        verdict, _path = project_verdict(raw, allowed)
        if verdict == "accept":
            accept += 1
        elif verdict == "ignore":
            ignore += 1
        else:
            reject += 1
    return accept, ignore, reject


def listing_names(objects: set[tuple[str, str]]) -> list[str | None]:
    names: list[str] = []
    for bucket, name in sorted(objects):
        if bucket not in ("project-files", "chat-attachments"):
            continue
        if split_part(name, 2) not in ("projects", "chat"):
            continue
        if split_part(name, 3) != PROJECT:
            continue
        names.append(name)
    return names


def truthy(value: str | None) -> bool:
    return value is not None and value != ""


class World:
    def __init__(self) -> None:
        self.lifecycle = "PENDING_DELETION"
        self.requester: str | None = REQUESTER
        self.storage_path: str | None = GOOD
        self.thumb: str | None = None
        self.url: str | None = None
        self.cover: str | None = None
        self.image: str | None = None
        self.questionnaires: list[tuple[str | None, str | None]] = []
        self.attachments: list[str | None] = []
        self.objects: set[tuple[str, str]] = set()
        self.extra_files: list[tuple[str | None, str | None, str | None]] = []
        self.extra_covers: list[str | None] = []
        self.extra_attachments: list[str | None] = []
        self.extra_questionnaires: list[tuple[str | None, str | None]] = []

    def copy(self) -> "World":
        other = World()
        other.__dict__.update(self.__dict__)
        other.questionnaires = list(self.questionnaires)
        other.attachments = list(self.attachments)
        other.objects = set(self.objects)
        other.extra_files = list(self.extra_files)
        other.extra_covers = list(self.extra_covers)
        other.extra_attachments = list(self.extra_attachments)
        other.extra_questionnaires = list(self.extra_questionnaires)
        return other


def allowed_owners(world: World) -> set[str]:
    allowed = {CLIENT.lower(), DESIGNER.lower(), UPLOADER.lower()}
    if world.attachments:
        allowed.add(SENDER.lower())
    return allowed


def consider(origin: str, bucket: str, value: str | None, found: dict[str, list[tuple[str, str]]], invalid: list[int]) -> None:
    if not truthy(value):
        return
    key = archive_key(value or "", bucket)
    if key:
        found[origin].append((bucket, key))
    else:
        invalid[0] += 1


def report_of(world: World) -> dict[str, str]:
    allowed = allowed_owners(world)
    groups = {
        "cover": [world.cover],
        "image": [world.image],
        "storage_path": [world.storage_path],
        "thumbnail": [world.thumb],
        "url": [world.url],
        "questionnaire_1": [row[0] for row in world.questionnaires],
        "questionnaire_2": [row[1] for row in world.questionnaires],
        "attachment": list(world.attachments),
        "listing": listing_names(world.objects),
    }
    found: dict[str, list[tuple[str, str]]] = {
        "storage_path": [],
        "thumbnail": [],
        "files_url": [],
        "other": [],
    }
    invalid = [0]

    def add_file(storage: str | None, thumb: str | None, url: str | None) -> None:
        if truthy(storage):
            consider("storage_path", "project-files", storage, found, invalid)
        elif truthy(url):
            consider("files_url", "project-files", url, found, invalid)
        if truthy(thumb):
            consider("thumbnail", "project-files", thumb, found, invalid)

    add_file(world.storage_path, world.thumb, world.url)
    for storage, thumb, url in world.extra_files:
        add_file(storage, thumb, url)
    consider("other", "project-files", world.cover, found, invalid)
    for cover in world.extra_covers:
        consider("other", "project-files", cover, found, invalid)
    for attachment in world.attachments:
        consider("other", "chat-attachments", attachment, found, invalid)
    for attachment in world.extra_attachments:
        consider("other", "chat-attachments", attachment, found, invalid)
    for designer, _response in world.questionnaires:
        consider("other", "project-files", designer, found, invalid)
    for designer, _response in world.extra_questionnaires:
        consider("other", "project-files", designer, found, invalid)

    distinct = set()
    for pairs in found.values():
        distinct.update(pairs)
    existing = {pair for pair in distinct if pair in world.objects}
    parsed = len(distinct)
    present = len(existing)
    result: dict[str, str] = {
        "file_lifecycle": (
            "pending_deletion" if world.lifecycle == "PENDING_DELETION"
            else "active" if world.lifecycle == "ACTIVE"
            else "unrecognized"
        ),
        "file_status_allows_approval": "1" if world.lifecycle == "PENDING_DELETION" else "0",
        "deletion_request_marker_present": "1" if world.requester else "0",
        "original_object_exists": object_exists(world.storage_path, world.objects, allowed, True),
        "thumbnail_object_exists": object_exists(world.thumb, world.objects, allowed, True),
    }
    for source in SOURCES:
        accept, ignore, reject = tally(groups[source], allowed)
        result[f"{source}_accept"] = str(accept)
        result[f"{source}_ignore"] = str(ignore)
        result[f"{source}_reject"] = str(reject)
    result.update(url_bits(world.url, world.objects, allowed))
    result["referenced_from_storage_path"] = str(len(found["storage_path"]))
    result["referenced_from_thumbnail"] = str(len(found["thumbnail"]))
    result["referenced_from_files_url"] = str(len(found["files_url"]))
    result["referenced_from_other_fields"] = str(len(found["other"]))
    result["parsed_reference_count"] = str(parsed)
    result["existing_reference_count"] = str(present)
    result["missing_reference_count"] = str(parsed - present)
    result["invalid_or_unparseable_reference_count"] = str(invalid[0])
    if set(result) != set(KEYS):
        fail("model keys drifted")
    if int(result["missing_reference_count"]) != parsed - present:
        fail("missing reference count drifted")
    return result


def check_model() -> None:
    base = report_of(World())
    expect = {
        "file_lifecycle": "pending_deletion",
        "file_status_allows_approval": "1",
        "deletion_request_marker_present": "1",
        "original_object_exists": "0",
        "thumbnail_object_exists": "0",
        "storage_path_accept": "1",
        "thumbnail_ignore": "1",
        "url_ignore": "1",
        "url_parser_accepts_for_project_deletion": "1",
        "url_parser_produces_user_archive_object": "0",
        "referenced_from_storage_path": "1",
        "parsed_reference_count": "1",
        "existing_reference_count": "0",
        "missing_reference_count": "1",
        "invalid_or_unparseable_reference_count": "0",
        "cover_ignore": "1",
        "image_ignore": "1",
        "attachment_accept": "0",
        "listing_accept": "0",
        "questionnaire_1_accept": "0",
    }
    for key, value in expect.items():
        if base[key] != value:
            fail(f"model base {key}")

    owned = World()
    owned.url = PUBLIC
    owned.objects.add(("project-files", GOOD))
    got = report_of(owned)
    if got["url_accept"] != "1" or got["url_trusted_storage_marker"] != "1" or got["url_corresponding_storage_object_exists"] != "1":
        fail("model public url")
    if got["original_object_exists"] != "1" or got["referenced_from_files_url"] != "0" or got["referenced_from_storage_path"] != "1":
        fail("model public url did not keep the storage reference")
    if got["existing_reference_count"] != "1" or got["missing_reference_count"] != "0":
        fail("model existing reference")

    replaced = World()
    replaced.storage_path = ""
    replaced.url = GOOD
    got = report_of(replaced)
    if got["referenced_from_files_url"] != "1" or got["referenced_from_storage_path"] != "0" or got["url_accept"] != "1":
        fail("model url fallback")

    external = World()
    external.cover = "https://example.com/a.png"
    external.image = GOOD
    external.questionnaires = [(None, GOOD)]
    got = report_of(external)
    if got["cover_ignore"] != "1" or got["image_accept"] != "1" or got["questionnaire_2_accept"] != "1":
        fail("model classify split")
    if got["referenced_from_other_fields"] != "0" or got["invalid_or_unparseable_reference_count"] != "1":
        fail("model image and response are not archive references")

    paired = World()
    paired.thumb = GOOD
    got = report_of(paired)
    if got["referenced_from_storage_path"] != "1" or got["referenced_from_thumbnail"] != "1" or got["parsed_reference_count"] != "1":
        fail("model dedupe")

    active = World()
    active.lifecycle = "ACTIVE"
    active.requester = None
    got = report_of(active)
    if got["file_lifecycle"] != "active" or got["file_status_allows_approval"] != "0" or got["deletion_request_marker_present"] != "0":
        fail("model active status")

    unknown = World()
    unknown.lifecycle = "NOT_A_STATUS"
    unknown.requester = REQUESTER
    got = report_of(unknown)
    if got["file_lifecycle"] != "unrecognized" or got["file_status_allows_approval"] != "0" or got["deletion_request_marker_present"] != "1":
        fail("model unrecognized status")

    listed = World()
    listed.objects.add(("chat-attachments", f"{CLIENT}/chat/{PROJECT}/a.png"))
    listed.objects.add(("avatars", GOOD))
    got = report_of(listed)
    if got["listing_accept"] != "1" or got["original_object_exists"] != "0" or got["existing_reference_count"] != "0":
        fail("model listing")

    blank = World()
    blank.storage_path = "   "
    blank.url = GOOD
    got = report_of(blank)
    if got["storage_path_ignore"] != "1" or got["referenced_from_files_url"] != "0" or got["invalid_or_unparseable_reference_count"] != "1":
        fail("model whitespace storage path")

    encoded = World()
    encoded.url = PUBLIC + "?token=%2F#frag"
    got = report_of(encoded)
    if got["url_reject"] != "1" or got["url_query_present"] != "1" or got["url_fragment_present"] != "1":
        fail("model encoded query")
    if got["url_parser_produces_user_archive_object"] != "1" or got["url_owner_prefix_match"] != "1":
        fail("model encoded query still yields an archive key")

    uploader_cover = World()
    uploader_cover.cover = f"{UPLOADER}/projects/{PROJECT}/a.png"
    uploader_cover.attachments = [f"{SENDER}/chat/{PROJECT}/a.png"]
    got = report_of(uploader_cover)
    if got["cover_accept"] != "1" or got["attachment_accept"] != "1":
        fail("model wider owner set")
    stranger = World()
    stranger.cover = f"{OTHER_USER}/projects/{PROJECT}/a.png"
    got = report_of(stranger)
    if got["cover_reject"] != "1" or got["referenced_from_other_fields"] != "1":
        fail("model stranger owner")


def sql_without_literals(sql: str) -> str:
    return re.sub(r"'(?:[^']|'')*'", "''", sql)


def fact_keys(sql: str) -> list[str]:
    return re.findall(r"\('([a-z0-9_]+)', wide\.", sql)


def classify_gate(text: str, returncode: int) -> str:
    if returncode != 0 or text != "TELEGRAM_OUTBOUND_PAUSED_OK":
        return "TELEGRAM_OUTBOUND_GATE_FAILED"
    return "TELEGRAM_OUTBOUND_PAUSED_OK"


def gate_status_code(payload: str) -> tuple[int, str]:
    code_text, _, raw = payload.partition("\n")
    if raw.endswith("\n"):
        raw = raw[:-1]
    try:
        code = int(code_text)
    except ValueError:
        return 1, ""
    if classify_gate(raw, code) != "TELEGRAM_OUTBOUND_PAUSED_OK":
        return 1, ""
    return 0, ""


def parse_report(text: str) -> dict[str, str] | None:
    if text.endswith("\n"):
        text = text[:-1]
    if text == "" or "\n\n" in text:
        return None
    lines = text.split("\n")
    if lines != sorted(lines) or len(lines) != len(KEYS) or len(set(lines)) != len(lines):
        return None
    found: dict[str, str] = {}
    for line in lines:
        if any(token in line for token in ("/", "@", "\\", " ", "\t", "eyJ")):
            return None
        if "=" not in line:
            return None
        key, value = line.split("=", 1)
        if key in ENUMS:
            if value not in ENUMS[key]:
                return None
        elif key in BITS:
            if value not in {"0", "1"}:
                return None
        elif key in COUNTS:
            if COUNT_RE.fullmatch(value) is None:
                return None
        else:
            return None
        found[key] = value
    if set(found) != set(KEYS):
        return None
    return found


def evaluate_report(text: str) -> tuple[str, str | None]:
    stripped = text[:-1] if text.endswith("\n") else text
    if stripped in {NO_CANDIDATE, AMBIGUOUS}:
        return stripped, stripped + "\n"
    found = parse_report(text)
    if found is None:
        return OUTPUT_REJECTED, None
    body = "".join(f"{key}={found[key]}\n" for key in sorted(KEYS))
    return "ok", body


def sample_report(**overrides: str) -> str:
    values = {key: "0" for key in KEYS}
    values["file_lifecycle"] = "pending_deletion"
    values.update(overrides)
    return "".join(f"{key}={values[key]}\n" for key in sorted(KEYS))


def check_reports() -> None:
    decision, body = evaluate_report(sample_report())
    if decision != "ok" or body != sample_report():
        fail("valid report was rejected")
    for key in BITS:
        decision, body = evaluate_report(sample_report(**{key: "2"}))
        if decision != OUTPUT_REJECTED or body is not None:
            fail("non-bit value was accepted")
        decision, body = evaluate_report(sample_report(**{key: "01"}))
        if decision != OUTPUT_REJECTED or body is not None:
            fail("wide bit was accepted")
    for key in COUNTS:
        decision, body = evaluate_report(sample_report(**{key: "01"}))
        if decision != OUTPUT_REJECTED or body is not None:
            fail("padded count was accepted")
        decision, body = evaluate_report(sample_report(**{key: "-1"}))
        if decision != OUTPUT_REJECTED or body is not None:
            fail("negative count was accepted")
        decision, body = evaluate_report(sample_report(**{key: "2"}))
        if decision != "ok":
            fail("small count was rejected")
    decision, body = evaluate_report(sample_report(file_lifecycle="ACTIVE"))
    if decision != OUTPUT_REJECTED or body is not None:
        fail("raw lifecycle status was accepted")
    decision, body = evaluate_report(sample_report(file_lifecycle="unrecognized"))
    if decision != "ok":
        fail("unrecognized lifecycle was rejected")
    leaked = sample_report().replace("=0", "=0/secret", 1)
    for sample in (
        leaked,
        sample_report() + "extra=0\n",
        "file_lifecycle=pending_deletion\n",
        NO_CANDIDATE + "\nfile_lifecycle=pending_deletion\n",
        AMBIGUOUS + " extra",
        "FILE_SOURCE_AUDIT_FAILED\n",
        "error: " + PROJECT + "\n",
        "user@example.com\n",
        "eyJhbGciOiJIUzI1NiJ9\n",
        GOOD + "\n",
        sample_report(file_lifecycle="pending_deletion extra"),
    ):
        decision, body = evaluate_report(sample)
        if decision != OUTPUT_REJECTED or body is not None:
            fail("sensitive or unexpected output was accepted")
    for code in (NO_CANDIDATE, AMBIGUOUS):
        decision, body = evaluate_report(code + "\n")
        if decision != code or body != code + "\n":
            fail("candidate code was rejected")
    secret = "bot-token " + PROJECT
    if classify_gate(secret, 0) != "TELEGRAM_OUTBOUND_GATE_FAILED" or secret in classify_gate(secret, 0):
        fail("gate classifier can echo its input")
    if classify_gate("TELEGRAM_OUTBOUND_ACTIVE_BLOCKED", 1) != "TELEGRAM_OUTBOUND_GATE_FAILED":
        fail("active telegram gate was accepted")
    if classify_gate("TELEGRAM_OUTBOUND_PAUSED_OK", 0) != "TELEGRAM_OUTBOUND_PAUSED_OK":
        fail("paused telegram gate was rejected")
    if gate_status_code("0\nTELEGRAM_OUTBOUND_PAUSED_OK\n") != (0, ""):
        fail("gate status did not accept the paused marker")
    if gate_status_code("1\nTELEGRAM_OUTBOUND_PAUSED_OK\n") != (1, ""):
        fail("failed gate status was accepted")


def check_static() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    sql = SQL_PATH.read_text(encoding="utf-8")
    shell = SHELL_PATH.read_text(encoding="utf-8")
    attempt = ATTEMPT_SQL.read_text(encoding="utf-8")
    path_sql = PATH_SQL.read_text(encoding="utf-8")
    if re.search(r"(?m)^on:\n(?:[ \t]+#.+\n)*[ \t]+workflow_dispatch:\n\npermissions:", workflow) is None:
        fail("workflow must be workflow_dispatch only")
    for banned in ("inputs:", "push:", "pull_request:", "schedule:", "workflow_call:"):
        if banned in workflow:
            fail(f"workflow contains {banned}")
    if not re.search(r"(?m)^permissions:\n  contents: read\n$", workflow):
        fail("workflow permissions are not contents read only")
    if "runs-on: [self-hosted, linux]" not in workflow:
        fail("workflow runner changed")
    if "group: vizium-production-change" not in workflow or "cancel-in-progress: false" not in workflow:
        fail("workflow is outside the production concurrency group")
    if "cancel-in-progress: true" in workflow:
        fail("workflow can cancel a running production change")
    reject_at = workflow.find("- name: Reject unless main")
    marker_at = workflow.find("- name: Confirm production concurrency")
    checkout_at = workflow.find("- name: Checkout")
    script_at = workflow.find("run: bash .github/scripts/deletion-file-source-audit.sh")
    if not (0 <= reject_at < marker_at < checkout_at < script_at):
        fail("main rejection must be the first step")
    if "PRODUCTION_CONCURRENCY_SERIALIZED_OK" not in workflow:
        fail("workflow does not record the production concurrency lock")
    if "persist-credentials: false" not in workflow:
        fail("checkout persists credentials")
    if workflow.count("if: github.ref == 'refs/heads/main'") != 3:
        fail("later steps must require main")
    if "actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09" not in workflow:
        fail("checkout pin changed")
    for token in FORBIDDEN:
        if token in workflow or token in shell or token in sql:
            fail(f"audit contains {token}")
    if "\t" in workflow:
        fail("workflow contains a tab")
    if not shell.startswith("#!/usr/bin/env bash\n") or "set -euo pipefail" not in shell:
        fail("shell mode is wrong")
    if re.search(r"(?m)^[ \t]*set[ \t]+.*-x", shell) or "eval" in shell or '"$@"' in shell:
        fail("shell can trace or evaluate extra commands")
    if '[ "$#" -ne 0 ]' not in shell or "docker cp " in shell or " rm " in shell:
        fail("shell accepts arguments or writes a container file")
    ref_at = shell.find('case "${GITHUB_REF-}" in')
    main_at = shell.find("refs/heads/main)")
    gate_at = shell.find("python3 scripts/vps-telegram-outbound-gate.py")
    docker_at = shell.find("docker ")
    if not (0 <= ref_at < main_at < gate_at < docker_at):
        fail("telegram gate must run before SQL")
    if "--gate-status >/dev/null 2>&1" not in shell or "--check-output" not in shell:
        fail("audit can print an unexpected result")
    if 'echo "$gate_raw"' in shell or "printf '%s\\n' \"$gate_raw\"" in shell:
        fail("shell can print the gate response")
    if shell.find("--gate-status") > shell.find("docker ") or shell.find("--gate-status") < 0:
        fail("gate classification must run before SQL")
    if shell.count("2>/dev/null") < 2 or "FILE_SOURCE_AUDIT_FAILED" not in shell:
        fail("stderr from the gate or database can reach the log")
    if "docker exec -i supabase-db psql" not in shell or "-f -" not in shell:
        fail("psql invocation changed")
    if "-v ON_ERROR_STOP=1" not in shell:
        fail("psql can continue after an error")
    stripped = sql_without_literals(sql)
    if WRITE_SQL.search(stripped):
        fail("sql is not read-only")
    if "BEGIN TRANSACTION READ ONLY;" not in sql or not sql.rstrip().endswith("COMMIT;"):
        fail("sql is not one read-only transaction")
    if re.search(r"(?i)(?<![\w-])SET(?![\w-])", stripped):
        fail("sql changes session configuration")
    for banned in (
        "FOR UPDATE",
        "FOR SHARE",
        "pg_notify",
        "dblink",
        "lo_import",
        "lo_export",
        "pg_read_file",
        "nextval",
        "setval",
        "pg_advisory",
        "LISTEN",
        "NOTIFY",
        "CREATE TEMP",
        "SELECT INTO",
    ):
        if banned.lower() in sql.lower():
            fail(f"sql contains {banned}")
    if re.search(r"(?i)(\.upload\(|\.download\(|\.remove\(|\.move\(|storage\.from\()", sql):
        fail("sql mutates storage")
    if re.search(r"\bpublic\.[a-z0-9_]+\s*\(", sql):
        fail("sql calls a database function")
    if "project_deletion_classify" in sql:
        fail("sql calls the project classifier")
    if "timestamptz '2026-09-28 05:00:00+00'" not in sql or "timestamptz '2026-09-28 06:30:00+00'" not in sql:
        fail("fixed window is missing")
    if "timestamptz '2026-09-28 12:00:00+00'" in sql or "timestamptz '2026-09-28 13:30:00+00'" in sql:
        fail("the previous window is present")
    if "timestamptz '2026-09-28 00:00:00+00'" in sql or "timestamptz '2026-09-29 00:00:00+00'" in sql:
        fail("the source audit widens into the whole day")
    if "AT TIME ZONE" in sql:
        fail("sql converts a timestamp")
    if "FILE_SOURCE_AUDIT" in attempt or "FILE_SOURCE_AUDIT" in path_sql:
        fail("an older audit was extended")
    if "timestamptz '2026-09-28 05:00:00+00'" not in attempt or "timestamptz '2026-09-28 06:30:00+00'" not in path_sql:
        fail("an older audit window changed")
    if "avatars" in sql:
        fail("sql lists a user prefix")
    if "image_url" not in sql or "client_response_url" not in sql or "designer_file_url" not in sql:
        fail("a classify source is missing")
    if "PENDING_DELETION" not in sql or "'pending_deletion'" not in sql or "'active'" not in sql or "'unrecognized'" not in sql:
        fail("lifecycle allow-list is missing")
    if re.search(r"deletion_requested_by\b[\s\S]{0,120}IS NOT NULL", sql) is None:
        fail("deletion marker is missing")
    keys = fact_keys(sql)
    if set(keys) != set(KEYS) or len(keys) != len(set(keys)):
        fail("fact keys drifted")
    final = sql[sql.lower().rfind("select lines.line"):]
    for banned in (
        "storage_path",
        "thumbnail_storage_path",
        "deletion_requested_by",
        "lifecycle_status",
        "objects.name",
        "cover_url",
        "image_url",
        "attachment_url",
        "designer_file_url",
        "client_response_url",
        "metadata",
        "raw",
    ):
        if banned in final:
            fail("final select can print a payload")
    if NO_CANDIDATE not in sql or AMBIGUOUS not in sql:
        fail("candidate codes are missing")
    if "counts.project_count = 1" not in sql or "counts.file_count = 1" not in sql:
        fail("flags can print for a non-unique file")
    if "counts.client_click_count = 1" not in sql or "counts.client_match_count = 1" not in sql:
        fail("flags can print without the client request")
    for marker in MARKERS:
        if marker not in sql:
            fail("storage marker is missing")
    if "uploader_id" not in sql or "sender_id" not in sql or "client_id" not in sql or "designer_id" not in sql:
        fail("owner set is incomplete")
    check_model()
    check_reports()
    print("deletion-file-source-audit-selftest OK")


def main(argv: list[str]) -> int:
    if len(argv) == 2 and argv[1] == "--check-output":
        decision, body = evaluate_report(sys.stdin.read())
        if decision == "ok" and body is not None:
            sys.stdout.write(body)
            return 0
        if decision in {NO_CANDIDATE, AMBIGUOUS} and body is not None:
            sys.stdout.write(body)
            return 1
        print(OUTPUT_REJECTED)
        return 1
    if len(argv) == 2 and argv[1] == "--gate-status":
        code, _ignored = gate_status_code(sys.stdin.read())
        return code
    if len(argv) == 2 and argv[1] == "--sql-fixture":
        return sql_fixture()
    if len(argv) != 1:
        print("FILE_SOURCE_AUDIT_ARGS_REJECTED")
        return 1
    try:
        check_static()
    except SystemExit as exc:
        print(exc)
        return 1
    return 0


def sql_fixture() -> int:
    import shutil
    import tempfile

    if shutil.which("initdb") is None and not Path("/usr/lib/postgresql/16/bin/initdb").exists():
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_UNAVAILABLE")
        return 1
    bindir = "/usr/lib/postgresql/16/bin"
    with tempfile.TemporaryDirectory(prefix="file-source-audit-") as tmp:
        data = Path(tmp) / "data"
        log = Path(tmp) / "log"
        subprocess.run(
            [f"{bindir}/initdb", "-D", str(data), "-A", "trust", "--username", "fixture"],
            check=True,
            capture_output=True,
        )
        proc = subprocess.run(
            [f"{bindir}/pg_ctl", "-D", str(data), "-l", str(log), "-o", f"-p 54331 -k {tmp} -c listen_addresses=", "start"],
            check=False,
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0:
            print("FILE_SOURCE_AUDIT_SQL_FIXTURE_UNAVAILABLE")
            return 1
        try:
            return run_sql_cases(tmp)
        finally:
            subprocess.run([f"{bindir}/pg_ctl", "-D", str(data), "stop", "-m", "immediate"], check=False, capture_output=True)


def psql(socket: str, statement: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["/usr/bin/psql", "-h", socket, "-p", "54331", "-U", "fixture", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-t", "-A", "-f", "-"],
        input=statement,
        text=True,
        capture_output=True,
        check=False,
    )


def quote(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + value.replace("'", "''") + "'"


def run_sql_cases(socket: str) -> int:
    schema = """
CREATE SCHEMA storage;
CREATE TABLE storage.objects (bucket_id text, name text);
CREATE TABLE public.projects (
  id uuid PRIMARY KEY,
  client_id uuid,
  designer_id uuid,
  cover_url text,
  image_url text
);
CREATE TABLE public.files (
  id uuid PRIMARY KEY,
  project_id uuid,
  storage_path text,
  thumbnail_storage_path text,
  url text,
  uploader_id uuid,
  lifecycle_status text,
  deletion_requested_by uuid
);
CREATE TABLE public.messages (
  id uuid PRIMARY KEY,
  project_id uuid,
  sender_id uuid,
  attachment_url text
);
CREATE TABLE public.project_questionnaires (
  id uuid PRIMARY KEY,
  project_id uuid,
  designer_file_url text,
  client_response_url text
);
CREATE TABLE public.deletion_requests (id uuid PRIMARY KEY, request_kind text, user_id uuid, status text);
CREATE TABLE public.project_deletion_jobs (
  id uuid PRIMARY KEY,
  project_id uuid,
  deletion_request_id uuid,
  created_at timestamptz
);
CREATE TABLE public.admin_audit_log (
  id uuid PRIMARY KEY,
  action_type text,
  created_at timestamptz,
  target_user_id uuid,
  metadata jsonb
);
"""
    if psql(socket, schema).returncode != 0:
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    unrelated_path = f"{CLIENT}/projects/{UNRELATED}/VISUALIZATIONS/other.png"
    seed = f"""
INSERT INTO public.projects (id, client_id, designer_id) VALUES
  ('{PROJECT}', '{CLIENT}', '{DESIGNER}'),
  ('{EXTRA_PROJECT}', '{OTHER_USER}', '{CLIENT}'),
  ('{UNRELATED}', '{OTHER_USER}', '{OTHER_USER}');
INSERT INTO public.deletion_requests (id, request_kind, user_id, status) VALUES
  ('{REQUEST}', 'designer_project', '{DESIGNER}', 'pending'),
  ('{CLIENT_REQUEST}', 'designer_client', '{CLIENT}', 'pending');
INSERT INTO public.project_deletion_jobs (id, project_id, deletion_request_id, created_at) VALUES
  ('{JOB}', '{PROJECT}', '{REQUEST}', timestamptz '2026-09-28 05:10:00+00');
INSERT INTO public.files (id, project_id, storage_path, thumbnail_storage_path, url, uploader_id, lifecycle_status, deletion_requested_by) VALUES
  ('{FILE}', '{PROJECT}', NULL, NULL, NULL, '{UPLOADER}', 'PENDING_DELETION', '{REQUESTER}'),
  ('{EXTRA_FILE}', '{EXTRA_PROJECT}', NULL, NULL, NULL, '{UPLOADER}', 'ACTIVE', NULL),
  ('{UNRELATED_FILE}', '{UNRELATED}', '{unrelated_path}', NULL, NULL, '{CLIENT}', 'ACTIVE', NULL);
INSERT INTO public.admin_audit_log (id, action_type, created_at, target_user_id, metadata) VALUES
  ('{AUDIT}', 'DELETE', timestamptz '2026-09-28 05:10:00+00', '{CLIENT}',
   jsonb_build_object('source', 'deletion_request', 'kind', 'designer_client', 'requestId', '{CLIENT_REQUEST}'));
"""
    if psql(socket, seed).returncode != 0:
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    audit_sql = SQL_PATH.read_text(encoding="utf-8")

    def apply(world: World) -> bool:
        questionnaires = []
        for index, (designer, response) in enumerate(world.questionnaires):
            row_id = f"21000000-0000-4000-8000-{index:012d}"
            questionnaires.append(
                f"('{row_id}', '{PROJECT}', {quote(designer)}, {quote(response)})"
            )
        for index, (designer, response) in enumerate(world.extra_questionnaires):
            row_id = f"22000000-0000-4000-8000-{index:012d}"
            questionnaires.append(
                f"('{row_id}', '{EXTRA_PROJECT}', {quote(designer)}, {quote(response)})"
            )
        messages = []
        for index, attachment in enumerate(world.attachments):
            row_id = f"31000000-0000-4000-8000-{index:012d}"
            messages.append(f"('{row_id}', '{PROJECT}', '{SENDER}', {quote(attachment)})")
        for index, attachment in enumerate(world.extra_attachments):
            row_id = f"32000000-0000-4000-8000-{index:012d}"
            messages.append(f"('{row_id}', '{EXTRA_PROJECT}', '{SENDER}', {quote(attachment)})")
        object_rows = ", ".join(
            "(" + quote(bucket) + ", " + quote(name) + ")" for bucket, name in sorted(world.objects)
        )
        extra_storage, extra_thumb, extra_url = (None, None, None)
        if world.extra_files:
            extra_storage, extra_thumb, extra_url = world.extra_files[0]
        extra_cover = world.extra_covers[0] if world.extra_covers else None
        statement = "DELETE FROM public.project_questionnaires; DELETE FROM public.messages; DELETE FROM storage.objects; "
        if questionnaires:
            statement += "INSERT INTO public.project_questionnaires (id, project_id, designer_file_url, client_response_url) VALUES " + ", ".join(questionnaires) + "; "
        if messages:
            statement += "INSERT INTO public.messages (id, project_id, sender_id, attachment_url) VALUES " + ", ".join(messages) + "; "
        if object_rows:
            statement += "INSERT INTO storage.objects (bucket_id, name) VALUES " + object_rows + "; "
        statement += (
            "UPDATE public.projects SET cover_url = " + quote(world.cover) + ", image_url = " + quote(world.image)
            + f" WHERE id = '{PROJECT}'; "
            "UPDATE public.projects SET cover_url = " + quote(extra_cover)
            + f" WHERE id = '{EXTRA_PROJECT}'; "
            "UPDATE public.files SET storage_path = " + quote(world.storage_path)
            + ", thumbnail_storage_path = " + quote(world.thumb)
            + ", url = " + quote(world.url)
            + ", lifecycle_status = " + quote(world.lifecycle)
            + ", deletion_requested_by = " + (f"'{world.requester}'" if world.requester else "NULL")
            + f" WHERE id = '{FILE}'; "
            "UPDATE public.files SET storage_path = " + quote(extra_storage)
            + ", thumbnail_storage_path = " + quote(extra_thumb)
            + ", url = " + quote(extra_url)
            + f" WHERE id = '{EXTRA_FILE}';"
        )
        return psql(socket, statement).returncode == 0

    def run_world(world: World) -> dict[str, str] | None:
        if not apply(world):
            return None
        ran = psql(socket, audit_sql)
        if ran.returncode != 0:
            return None
        if any(token in ran.stdout for token in LEAK_TOKENS):
            return None
        decision, body = evaluate_report(ran.stdout)
        if decision != "ok" or body is None:
            return None
        parsed = parse_report(body)
        if parsed is None:
            return None
        return parsed

    worlds = [World()]
    public = World()
    public.url = PUBLIC
    public.objects.add(("project-files", GOOD))
    worlds.append(public)
    fallback = World()
    fallback.storage_path = ""
    fallback.url = GOOD
    worlds.append(fallback)
    external = World()
    external.cover = "https://example.com/a.png"
    external.image = GOOD
    external.questionnaires = [(None, GOOD)]
    worlds.append(external)
    paired = World()
    paired.thumb = GOOD
    worlds.append(paired)
    active = World()
    active.lifecycle = "ACTIVE"
    active.requester = None
    worlds.append(active)
    unknown = World()
    unknown.lifecycle = "NOT_A_STATUS"
    worlds.append(unknown)
    listed = World()
    listed.objects.add(("chat-attachments", f"{CLIENT}/chat/{PROJECT}/a.png"))
    listed.objects.add(("avatars", GOOD))
    listed.objects.add(("project-files", f"{CLIENT}/projects/{PROJECT}"))
    worlds.append(listed)
    blank = World()
    blank.storage_path = "   "
    blank.url = GOOD
    worlds.append(blank)
    encoded = World()
    encoded.url = PUBLIC + "?token=%2F#frag"
    encoded.objects.add(("project-files", GOOD))
    worlds.append(encoded)
    uploader_cover = World()
    uploader_cover.cover = f"{UPLOADER}/projects/{PROJECT}/a.png"
    uploader_cover.attachments = [f"{SENDER}/chat/{PROJECT}/a.png"]
    worlds.append(uploader_cover)
    stranger = World()
    stranger.cover = f"{OTHER_USER}/projects/{PROJECT}/a.png"
    worlds.append(stranger)
    many = World()
    many.questionnaires = [(GOOD, None), (f"{CLIENT}/projects/{PROJECT}/../a.png", "plain")]
    many.attachments = [f"{CLIENT}/chat/{PROJECT}/a.png", None]
    many.extra_files = [(GOOD, None, PUBLIC)]
    many.extra_covers = ["https://example.com/cover.png"]
    many.extra_questionnaires = [(GOOD, GOOD)]
    many.extra_attachments = [f"{SENDER}/chat/{PROJECT}/a.png"]
    worlds.append(many)
    for world in worlds:
        got = run_world(world)
        if got is None or got != report_of(world):
            print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
            return 1

    def expect_code(statement: str, code: str) -> bool:
        if psql(socket, statement).returncode != 0:
            return False
        ran = psql(socket, audit_sql)
        if ran.returncode != 0:
            return False
        if any(token in ran.stdout for token in LEAK_TOKENS):
            return False
        decision, body = evaluate_report(ran.stdout)
        if code == "ok":
            return decision == "ok" and body is not None
        return decision == code and body == code + "\n"

    if not expect_code(
        f"UPDATE public.project_deletion_jobs SET created_at = timestamptz '2026-09-28 06:30:00+00' WHERE id = '{JOB}';",
        NO_CANDIDATE,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"UPDATE public.project_deletion_jobs SET created_at = timestamptz '2026-09-28 05:00:00+00' WHERE id = '{JOB}';",
        "ok",
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"UPDATE public.project_deletion_jobs SET created_at = timestamptz '2026-09-28 04:59:00+00' WHERE id = '{JOB}';",
        NO_CANDIDATE,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"UPDATE public.project_deletion_jobs SET created_at = timestamptz '2026-09-28 06:29:00+00' WHERE id = '{JOB}';",
        "ok",
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"UPDATE public.admin_audit_log SET created_at = timestamptz '2026-09-28 06:30:00+00' WHERE id = '{AUDIT}';",
        NO_CANDIDATE,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"UPDATE public.admin_audit_log SET created_at = timestamptz '2026-09-28 05:00:00+00' WHERE id = '{AUDIT}';",
        "ok",
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"INSERT INTO public.files (id, project_id, uploader_id, lifecycle_status) VALUES ('12121212-1212-4212-8212-12121212abd0', '{PROJECT}', '{UPLOADER}', 'ACTIVE');",
        AMBIGUOUS,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        "DELETE FROM public.files WHERE id = '12121212-1212-4212-8212-12121212abd0'; "
        f"INSERT INTO public.project_deletion_jobs (id, project_id, deletion_request_id, created_at) VALUES ('15151515-1515-4515-8515-15151515abce', '{PROJECT}', '{REQUEST}', timestamptz '2026-09-28 05:20:00+00');",
        AMBIGUOUS,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        "DELETE FROM public.project_deletion_jobs WHERE id = '15151515-1515-4515-8515-15151515abce'; "
        "DELETE FROM public.admin_audit_log;",
        NO_CANDIDATE,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        f"INSERT INTO public.admin_audit_log (id, action_type, created_at, target_user_id, metadata) VALUES ('{AUDIT}', 'DELETE', timestamptz '2026-09-28 05:10:00+00', '{CLIENT}', jsonb_build_object('source', 'deletion_request', 'kind', 'designer_client', 'requestId', '{CLIENT_REQUEST}')); "
        f"INSERT INTO public.admin_audit_log (id, action_type, created_at, target_user_id, metadata) VALUES ('16161616-1616-4616-8616-16161616abce', 'DELETE', timestamptz '2026-09-28 05:12:00+00', '{CLIENT}', jsonb_build_object('source', 'deletion_request', 'kind', 'designer_client', 'requestId', '{CLIENT_REQUEST}'));",
        AMBIGUOUS,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    if not expect_code(
        "DELETE FROM public.admin_audit_log WHERE id = '16161616-1616-4616-8616-16161616abce'; "
        f"UPDATE public.files SET project_id = '{UNRELATED}' WHERE id = '{FILE}';",
        NO_CANDIDATE,
    ):
        print("FILE_SOURCE_AUDIT_SQL_FIXTURE_FAILED")
        return 1
    print("deletion-file-source-audit-sql-fixture OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
