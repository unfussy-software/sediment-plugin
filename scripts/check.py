#!/usr/bin/env python3
"""Checks this repository's structure. Run from anywhere: python3 scripts/check.py

Every check names the rule it holds and why. CI runs it on every push and pull
request. It needs nothing but Python 3's standard library.
"""
import json
import os
import re
import stat
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
failures = []


def fail(rule, detail):
    failures.append(f"{rule}: {detail}")


def path(*parts):
    return os.path.join(ROOT, *parts)


def text(*parts):
    with open(path(*parts), encoding="utf-8") as handle:
        return handle.read()


def load(*parts):
    try:
        return json.loads(text(*parts))
    except (OSError, ValueError) as error:
        fail("readable JSON", f"{os.path.join(*parts)}: {error}")
        return {}


# -- Integrations and their manifests ----------------------------------------

LEVELS = {1, 2, 3, 4}
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]*$")
DATE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
SKIP = {".git", ".github", "scripts", "docs", "contract", "kit", "template", ".claude-plugin", ".agents"}


def integration_folders():
    for entry in sorted(os.listdir(ROOT)):
        if entry in SKIP or entry.startswith(".") or not os.path.isdir(path(entry)):
            continue
        yield entry


def check_steps(rule, where, steps):
    """A harness's optional steps: its install as commands, one per entry."""
    if not isinstance(steps, list) or not steps:
        fail(rule, f"{where}: steps lists at least one step")
        return
    for number, step in enumerate(steps, 1):
        at = f"{where}: step {number}"
        if not isinstance(step, dict) or set(step) != {"in", "run"}:
            found = sorted(step) if isinstance(step, dict) else step
            fail(rule, f"{at} has in and run and no other key, not {found!r}")
            continue
        if not isinstance(step["in"], str) or not step["in"].strip():
            fail(rule, f"{at}'s in says where its commands are run")
        run = step["run"]
        if not isinstance(run, list) or not run or not all(isinstance(c, str) and c.strip() for c in run):
            fail(rule, f"{at}'s run lists at least one command, none of them empty")
            continue
        for command in run:
            if "\n" in command or "\r" in command:
                fail(rule, f"{at} has a command with a newline, {command!r}: give each its own entry")


def check_manifest(folder):
    rule = "every integration has a valid integration.json"
    if not os.path.isfile(path(folder, "integration.json")):
        fail(rule, f"{folder}/ has no integration.json (see docs/manifest.md)")
        return None
    m = load(folder, "integration.json")
    for key in ["name", "title", "description", "tier", "status", "maintainer", "contract", "harnesses"]:
        if key not in m:
            fail(rule, f"{folder}/integration.json lacks {key}")
    if m.get("name") != folder:
        fail(rule, f"{folder}/integration.json names itself {m.get('name')!r}, not its folder")
    if m.get("tier") not in {"first-party", "community"}:
        fail(rule, f"{folder}: tier is first-party or community")
    if m.get("status") not in {"maintained", "unmaintained"}:
        fail(rule, f"{folder}: status is maintained or unmaintained")
    maintainer = m.get("maintainer") or {}
    if not maintainer.get("name") or not re.match(r"^[A-Za-z0-9-]+$", str(maintainer.get("github", ""))):
        fail(rule, f"{folder}: maintainer needs a name and a GitHub login")
    if not isinstance(m.get("contract"), int) or isinstance(m.get("contract"), bool) or m.get("contract", 0) < 1:
        fail(rule, f"{folder}: contract is the contract version, a whole number from 1")
    harnesses = m.get("harnesses")
    if not isinstance(harnesses, list) or not harnesses:
        fail(rule, f"{folder}: harnesses lists at least one")
        harnesses = []
    for h in harnesses:
        name = h.get("harness", "?")
        if not SLUG.match(str(h.get("harness", ""))):
            fail(rule, f"{folder}: harness {name!r} is lowercase with hyphens")
        if h.get("level") not in LEVELS:
            fail(rule, f"{folder} {name}: level is 1, 2, 3 or 4")
        if "tested_version" not in h or not (h["tested_version"] is None or isinstance(h["tested_version"], str)):
            fail(rule, f"{folder} {name}: tested_version is a string, or null when the app has none to read")
        if not DATE.match(str(h.get("tested_on", ""))):
            fail(rule, f"{folder} {name}: tested_on is a date, YYYY-MM-DD")
        if not str(h.get("install", "")).strip():
            fail(rule, f"{folder} {name}: install says how to install it")
        if "steps" in h:
            check_steps(rule, f"{folder} {name}", h["steps"])
    # The kit's test (kit/check-integration), optional.
    test = m.get("test")
    if test is not None:
        cwd = test.get("cwd", ".") if isinstance(test, dict) else None
        if not isinstance(test, dict) or not str(test.get("command", "")).strip():
            fail(rule, f"{folder}: test has a command")
        elif not isinstance(cwd, str) or os.path.isabs(cwd) or ".." in cwd.split("/"):
            fail(rule, f"{folder}: test's cwd is a folder inside the integration's")
        elif not isinstance(test.get("opens_sediment", False), bool):
            fail(rule, f"{folder}: test's opens_sediment is true or false")
    return m


manifests = {folder: check_manifest(folder) for folder in integration_folders()}

# The template is a manifest to copy, never one to list: checked, but kept out
# of the marketplace rules. Its test is what the kit shows passing.
template = check_manifest("template")
if template is not None and "test" not in template:
    fail("the template declares a test", "template/integration.json")

# -- The marketplaces publish first-party plugins alone ----------------------
# Both files publish under Unfussy Software's name into Claude Desktop, Claude
# Code, ChatGPT and Codex. A community integration installs through its own
# harness and is never listed here.

claude_market = load(".claude-plugin", "marketplace.json")
agents_market = load(".agents", "plugins", "marketplace.json")
listed = []
for entry in claude_market.get("plugins", []):
    listed.append(("Claude's marketplace", entry.get("name"), str(entry.get("source", ""))))
for entry in agents_market.get("plugins", []):
    source = entry.get("source") or {}
    if source.get("source") != "local":
        fail("the marketplaces list local folders", f"{entry.get('name')} in .agents is not a local source")
    listed.append(("the Agent Plugins marketplace", entry.get("name"), str(source.get("path", ""))))
for market, name, source in listed:
    folder = source[2:] if source.startswith("./") else source
    m = manifests.get(folder)
    if m is None:
        fail("the marketplaces list first-party plugins only", f"{market} lists {name} at {source}, which has no manifest")
    elif m.get("tier") != "first-party":
        fail("the marketplaces list first-party plugins only", f"{market} lists {name}, which is {m.get('tier')}")
    if name != folder:
        fail("a listed plugin is named for its folder", f"{market} lists {name} at {source}")
# Claude Desktop reads the same file as Claude Code and installs any plugin in
# it; one meant for Claude Code alone says so first.
for entry in claude_market.get("plugins", []):
    m = manifests.get(str(entry.get("source", ""))[2:]) or {}
    harnesses = {h.get("harness") for h in m.get("harnesses", [])}
    if harnesses == {"claude-code"} and not str(entry.get("description", "")).startswith("For Claude Code"):
        fail("a plugin for Claude Code alone says so", f"{entry.get('name')}'s description starts 'For Claude Code'")

# -- The sediment plugin (SED-192, SED-237, SED-239) -------------------------

S = "sediment"
claude = load(S, ".claude-plugin", "plugin.json")
agents = load(S, "plugin.json")

# One version for the whole product: neither manifest carries its own.
for name, manifest in [("Claude's", claude), ("the Agent Plugins", agents)]:
    if manifest.get("name") != "sediment":
        fail("the plugin is named sediment", f"{name} manifest")
    if "version" in manifest:
        fail("the plugin carries no version", f"{name} manifest has one")

# Claude's directory refuses a plugin with no license, and each app reads its
# own manifest, so the two say the same.
if claude.get("license") != "Apache-2.0":
    fail("both manifests name one license", "Claude's manifest is not Apache-2.0")
for key in ["license", "homepage", "repository"]:
    if key not in claude or claude.get(key) != agents.get(key):
        fail("both manifests name one license and one home", key)
if claude.get("repository") != "https://github.com/unfussy-software/sediment-plugin":
    fail("the plugin names this repository", claude.get("repository"))

# The license at the root, NOTICE reserving the name and icon.
if "Apache License\n                           Version 2.0, January 2004" not in text("LICENSE"):
    fail("the license is Apache 2.0", "LICENSE")
notice = text("NOTICE")
if "sediment/assets/icon.png" not in notice or "all rights to them are reserved" not in notice:
    fail("NOTICE reserves the name and icon", "NOTICE")

# A mismatched Agent Plugins spec version disables the plugin's servers.
release = "https://agent-plugins.org/schemas/1.0.0/"
if agents.get("$schema") != release + "plugin.schema.json":
    fail("the portable pair targets Agent Plugins 1.0", "plugin.json")
portable_mcp = load(S, "mcp.json")
if portable_mcp.get("$schema") != release + "mcp.schema.json":
    fail("the portable pair targets Agent Plugins 1.0", "mcp.json")

# ChatGPT and Codex drop a server with an absolute command, /bin/sh included.
server = (portable_mcp.get("mcpServers") or {}).get("sediment") or {}
if server.get("type") != "stdio" or server.get("command") != "./server/sediment-mcp" or "args" in server:
    fail("the Agent Plugins entry runs the launcher itself", json.dumps(server))

# Claude's entry runs it too, never through sh, so a reviewer reads through to it.
claude_mcp = load(S, ".mcp.json")
server = (claude_mcp.get("mcpServers") or {}).get("sediment") or {}
if server.get("command") != "${CLAUDE_PLUGIN_ROOT}/server/sediment-mcp" or "args" in server:
    fail("Claude's entry runs the launcher itself", json.dumps(server))

# So the launcher's exec bit is part of the contract.
launcher = path(S, "server", "sediment-mcp")
if not os.path.isfile(launcher) or not os.stat(launcher).st_mode & stat.S_IXUSR:
    fail("the launcher is executable", "sediment/server/sediment-mcp")
else:
    body = text(S, "server", "sediment-mcp")
    first = body.find("/Applications/Sediment.app/Contents/Helpers/sediment")
    lookup = body.find("kMDItemCFBundleIdentifier == 'com.unfussysoftware.Sediment'")
    if first < 0 or lookup < 0 or first > lookup:
        fail("the launcher looks in /Applications, then by bundle id", "sediment-mcp")
    if 'exec "$helper" mcp' not in body or "command -v" in body:
        fail("the launcher runs the app's own helper, never one on PATH", "sediment-mcp")
    # Stdout is the protocol's: a word there breaks the client.
    for line in body.splitlines():
        if "echo" in line and ">&2" not in line:
            fail("the launcher speaks only to stderr", line.strip())

# One icon, and each listing points at it.
if not os.path.isfile(path(S, "assets", "icon.png")):
    fail("the icon is where both apps look", "sediment/assets/icon.png")
if claude.get("icon") != "./assets/icon.png":
    fail("the icon is where both apps look", "Claude's icon")
interface = ((agents.get("extensions") or {}).get("com.openai") or {}).get("interface") or {}
if interface.get("logo") != "./assets/icon.png" or interface.get("composerIcon") != "./assets/icon.png":
    fail("the icon is where both apps look", "OpenAI's logo and composerIcon")

# Claude's directory listing reads its name and links from the manifest.
expected = {
    "displayName": "Sediment",
    "documentationUrl": "https://unfussy.software/sediment/docs/basics#working-with-agents",
    "supportUrl": "https://github.com/unfussy-software/sediment-plugin/issues",
    "privacyPolicyUrl": "https://unfussy.software/sediment/privacy",
}
for key, value in expected.items():
    if claude.get(key) != value:
        fail("Claude's listing names itself and its links", key)

# Cowork refuses an upload with a top-level bin/.
if os.path.exists(path(S, "bin")):
    fail("the plugin ships no bin directory", "sediment/bin")
# The server carries the filing steps; a skill would be a second copy.
if os.path.exists(path(S, "skills")):
    fail("the plugin ships no skills", "sediment/skills")

if failures:
    print(f"{len(failures)} problem(s):")
    for line in failures:
        print(f"  - {line}")
    sys.exit(1)
print(f"ok: {len(manifests)} integration(s), {len(listed)} marketplace entries")
