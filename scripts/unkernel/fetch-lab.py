#!/usr/bin/env python3
"""Download the Alpine image, minirootfs, and aarch64 package closure the lab boots."""

from __future__ import annotations

import hashlib
import io
import json
import re
import tarfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PKG = json.loads((ROOT / "node_modules/unkernel/package.json").read_text())
VERSION = PKG["version"]
RELEASE = f"https://github.com/pithings/unkernel/releases/download/v{VERSION}"
ALPINE = "v3.24"
ARCH = "aarch64"
CDN = "https://dl-cdn.alpinelinux.org/alpine"
MIRROR_ROOT = ROOT / "public/alpine-mirror/alpine" / ALPINE
DISTRO_PATH = ROOT / "public/distros/alpine.erofs"
IMAGE_STAMP = ROOT / "src/lib/alpineImage.ts"
MINIROOT_DIR = ROOT / "public/distros"
REPOS = ("main", "community")
ROOTS = (
    "bash",
    "curl",
    "podman",
    "podman-docker",
    "iptables",
    "ip6tables",
    "fuse-overlayfs",
    "slirp4netns",
    "ca-certificates",
    "git",
    "postgresql18",
    "postgresql18-client",
    "python3",
    "sqlite",
    "nodejs",
    "valkey",
    "unzip",
    "zsh",
    "vim",
    "tree",
    "fastfetch",
)


def fetch(url: str) -> bytes:
    print(f"fetch {url}")
    with urllib.request.urlopen(url, timeout=120) as response:
        return response.read()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def dep_name(token: str) -> str:
    token = token.strip()
    if not token or token.startswith("!"):
        return ""
    return re.split(r"[<>=~]", token, maxsplit=1)[0]


def parse_index(raw: str, repo: str) -> list[dict[str, str]]:
    packages: list[dict[str, str]] = []
    for block in raw.split("\n\n"):
        record: dict[str, str] = {"_repo": repo}
        for line in block.splitlines():
            if ":" not in line:
                continue
            key, value = line.split(":", 1)
            record[key] = value
        if "P" in record:
            packages.append(record)
    return packages


def load_indexes() -> tuple[dict[str, dict[str, str]], dict[str, dict[str, str]], dict[str, bytes], list[dict[str, str]]]:
    by_name: dict[str, dict[str, str]] = {}
    by_provide: dict[str, dict[str, str]] = {}
    catalog: list[dict[str, str]] = []
    blobs: dict[str, bytes] = {}
    for repo in REPOS:
        url = f"{CDN}/{ALPINE}/{repo}/{ARCH}/APKINDEX.tar.gz"
        blob = fetch(url)
        blobs[repo] = blob
        with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as archive:
            member = archive.extractfile("APKINDEX")
            if member is None:
                raise SystemExit(f"{repo} index has no APKINDEX")
            raw = member.read().decode()
        for record in parse_index(raw, repo):
            catalog.append(record)
            by_name.setdefault(record["P"], record)
            for provide in record.get("p", "").split():
                by_provide.setdefault(dep_name(provide), record)
    return by_name, by_provide, blobs, catalog


def resolve(
    by_name: dict[str, dict[str, str]],
    by_provide: dict[str, dict[str, str]],
    catalog: list[dict[str, str]],
) -> list[dict[str, str]]:
    chosen: dict[str, dict[str, str]] = {}
    stack = list(ROOTS)
    missing: list[str] = []

    def add(record: dict[str, str]) -> None:
        if record["P"] in chosen:
            return
        chosen[record["P"]] = record
        for token in record.get("D", "").split():
            dep = dep_name(token)
            if dep and dep not in chosen:
                stack.append(dep)

    def drain() -> None:
        while stack:
            name = stack.pop()
            if not name or name in chosen:
                continue
            record = by_name.get(name) or by_provide.get(name)
            if record is None:
                missing.append(name)
                continue
            add(record)

    drain()
    # Alpine install_if packages (for example git-init-template) are not dependencies.
    # Their own dependencies still have to be fetched, so drain the stack again.
    grew = True
    while grew:
        grew = False
        for record in catalog:
            if record["P"] in chosen:
                continue
            trigger = dep_name(record.get("i", "").split()[0] if record.get("i") else "")
            if trigger and trigger in chosen:
                add(record)
                grew = True
        if stack:
            drain()
            grew = True
    if missing:
        print("unresolved (skipped): " + ", ".join(sorted(set(missing))))
    return list(chosen.values())


def write_image_stamp(alpine: dict[str, object]) -> None:
    text = (
        "// Written by scripts/unkernel/fetch-lab.py from the unkernel release.\n"
        f"export const ALPINE_IMAGE_ID = '{alpine['image']}'\n"
        f"export const ALPINE_IMAGE_SHA = '{alpine['sha256']}'\n"
    )
    if not IMAGE_STAMP.is_file() or IMAGE_STAMP.read_text() != text:
        IMAGE_STAMP.write_text(text)
        print(f"wrote {IMAGE_STAMP}")


def download_distro() -> None:
    meta = json.loads(fetch(f"{RELEASE}/distros.json").decode())
    alpine = next(item for item in meta["distros"] if item["name"] == "alpine")
    write_image_stamp(alpine)
    DISTRO_PATH.parent.mkdir(parents=True, exist_ok=True)
    if DISTRO_PATH.is_file() and DISTRO_PATH.stat().st_size == alpine["size"]:
        digest = sha256(DISTRO_PATH.read_bytes())
        if digest == alpine["sha256"]:
            print(f"distro ok {DISTRO_PATH}")
            return
    data = fetch(f"{RELEASE}/{alpine['file']}")
    if sha256(data) != alpine["sha256"] or len(data) != alpine["size"]:
        raise SystemExit("alpine.erofs checksum mismatch")
    DISTRO_PATH.write_bytes(data)
    print(f"wrote {DISTRO_PATH} ({len(data)} bytes)")


def download_minirootfs() -> None:
    listing = fetch(f"{CDN}/{ALPINE}/releases/{ARCH}/").decode()
    names = sorted(set(re.findall(r"alpine-minirootfs-[\d.]+-aarch64\.tar\.gz", listing)))
    if not names:
        raise SystemExit("no aarch64 minirootfs in the Alpine release listing")
    name = names[-1]
    dest = MINIROOT_DIR / name
    alias = MINIROOT_DIR / "alpine-minirootfs.tar.gz"
    if not dest.is_file():
        data = fetch(f"{CDN}/{ALPINE}/releases/{ARCH}/{name}")
        dest.write_bytes(data)
        print(f"wrote {dest} ({len(data)} bytes)")
    else:
        print(f"minirootfs ok {dest}")
    if alias.is_symlink() or alias.is_file():
        alias.unlink()
    alias.symlink_to(name)


def download_packages() -> None:
    by_name, by_provide, indexes, catalog = load_indexes()
    packages = resolve(by_name, by_provide, catalog)
    total = 0
    for repo, blob in indexes.items():
        dest = MIRROR_ROOT / repo / ARCH / "APKINDEX.tar.gz"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(blob)
        total += len(blob)
    for record in packages:
        repo = record["_repo"]
        filename = f"{record['P']}-{record['V']}.apk"
        dest = MIRROR_ROOT / repo / ARCH / filename
        if dest.is_file() and record.get("S") and dest.stat().st_size == int(record["S"]):
            total += dest.stat().st_size
            continue
        data = fetch(f"{CDN}/{ALPINE}/{repo}/{ARCH}/{filename}")
        dest.write_bytes(data)
        total += len(data)
    print(f"mirror {len(packages)} packages, {total / (1024 * 1024):.1f} MiB")


def download_bun() -> None:
    name = "bun-linux-aarch64-musl.zip"
    dest = MINIROOT_DIR / name
    url = "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/" + name
    if dest.is_file() and dest.stat().st_size > 1_000_000:
        print(f"bun ok {dest}")
        return
    dest.write_bytes(fetch(url))
    print(f"wrote {dest} ({dest.stat().st_size} bytes)")


def download_shell_extras() -> None:
    extras = {
        "neofetch": "https://raw.githubusercontent.com/dylanaraps/neofetch/master/neofetch",
        "screenfetch": "https://raw.githubusercontent.com/KittyKatt/screenFetch/master/screenfetch-dev",
        "ohmyzsh.tar.gz": "https://github.com/ohmyzsh/ohmyzsh/archive/refs/heads/master.tar.gz",
    }
    MINIROOT_DIR.mkdir(parents=True, exist_ok=True)
    for name, url in extras.items():
        dest = MINIROOT_DIR / name
        if dest.is_file() and dest.stat().st_size > 1000:
            print(f"{name} ok {dest}")
            continue
        dest.write_bytes(fetch(url))
        print(f"wrote {dest} ({dest.stat().st_size} bytes)")


def main() -> None:
    download_distro()
    download_minirootfs()
    download_bun()
    download_shell_extras()
    download_packages()


if __name__ == "__main__":
    main()
