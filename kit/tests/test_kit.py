"""The kit's own tests: python3 -m unittest discover kit/tests

The fake answers every fixture as the real command printed it, and each rule
the checker holds is shown failing: plant the violation, watch it fail with
the rule's words.
"""
import importlib.machinery
import importlib.util
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest

KIT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(KIT)
FAKE = os.path.join(KIT, "fake-sediment")
CHECK = os.path.join(KIT, "check-integration")
FIXTURES = os.path.join(ROOT, "contract", "fixtures")


def load_fake():
    """kit/fake-sediment as a module, for its scenario_of: the tests map fixtures as it does."""
    loader = importlib.machinery.SourceFileLoader("fake_sediment", FAKE)
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader("fake_sediment", loader))
    writes, sys.dont_write_bytecode = sys.dont_write_bytecode, True  # no kit/__pycache__ beside the fake
    try:
        loader.exec_module(module)
    finally:
        sys.dont_write_bytecode = writes
    return module


scenario_of = load_fake().scenario_of


def fake(argv, scenario="ok", log=None, contract=None, destination_exists=False, fixture=None):
    env = dict(os.environ, SEDIMENT_KIT_SCENARIO=scenario)
    env.pop("SEDIMENT_KIT_LOG", None)
    env.pop("SEDIMENT_KIT_CONTRACT", None)
    env.pop("SEDIMENT_KIT_DESTINATION_EXISTS", None)
    env.pop("SEDIMENT_KIT_FIXTURE", None)
    if destination_exists:
        env["SEDIMENT_KIT_DESTINATION_EXISTS"] = "1"
    if fixture:
        env["SEDIMENT_KIT_FIXTURE"] = fixture
    if log:
        env["SEDIMENT_KIT_LOG"] = log
    if contract:
        env["SEDIMENT_KIT_CONTRACT"] = contract
    return subprocess.run([sys.executable, FAKE, *argv], capture_output=True, encoding="utf-8", env=env)


class FakeSediment(unittest.TestCase):
    def test_answers_every_fixture_as_recorded(self):
        for entry in sorted(os.listdir(FIXTURES)):
            name = entry[:-5]
            with open(os.path.join(FIXTURES, entry), encoding="utf-8") as handle:
                f = json.load(handle)
            with self.subTest(fixture=name):
                done = fake(f["argv"][1:], scenario_of(name) or "ok",
                            destination_exists=name.endswith("-file-exists"), fixture=name)
                self.assertEqual(done.returncode, f["exit_code"])
                self.assertEqual(json.loads(done.stdout) if done.stdout else None, f["stdout"])
                self.assertEqual(json.loads(done.stderr) if done.stderr else None, f["stderr"])

    def test_not_running_refuses_every_command_but_the_capability_check(self):
        for argv in (["search", "x", "--json", "--no-launch"], ["find", "x", "--json", "--no-launch"]):
            done = fake(argv, "not-running")
            self.assertEqual(done.returncode, 2)
            self.assertEqual(json.loads(done.stderr)["error"]["code"], "app_unavailable")
        self.assertEqual(fake(["--version", "--json"], "not-running").returncode, 0)

    def test_a_scenarios_fixture_follows_its_name_and_never_answers_the_ok_shelf(self):
        # A fixture published for not-running, with the same argv as search.json:
        # the fake ignores --no-launch when it matches, so a list of names that
        # missed it would let it answer the ok shelf's search.
        with tempfile.TemporaryDirectory() as tmp:
            contract = os.path.join(tmp, "contract")
            shutil.copytree(os.path.join(ROOT, "contract"), contract)
            with open(os.path.join(FIXTURES, "search.json"), encoding="utf-8") as handle:
                argv = json.load(handle)["argv"]
            with open(os.path.join(FIXTURES, "read-sediment-not-running.json"), encoding="utf-8") as handle:
                refusal = json.load(handle)
            with open(os.path.join(contract, "fixtures", "search-sediment-not-running.json"), "w",
                      encoding="utf-8") as handle:
                json.dump({**refusal, "argv": argv, "schema": "search.json"}, handle)
            log = os.path.join(tmp, "calls.jsonl")
            call = [*argv[1:], "--no-launch"]
            ok = fake(call, "ok", log=log, contract=contract)
            not_running = fake(call, "not-running", log=log, contract=contract)
            with open(log, encoding="utf-8") as handle:
                answered = [json.loads(line)["fixture"] for line in handle]
        self.assertEqual(ok.returncode, 0, ok.stderr)
        self.assertTrue(json.loads(ok.stdout)["search"]["rows"])
        self.assertEqual(not_running.returncode, 2)
        self.assertEqual(json.loads(not_running.stderr)["error"]["code"], "app_unavailable")
        self.assertEqual(answered, ["search", "search-sediment-not-running"])
        self.assertEqual(scenario_of("search-sediment-not-running"), "not-running")

    def test_one_call_with_several_fixtures_answers_the_plain_one_unless_asked(self):
        # One read, recorded twice more under longer names, both of which sort
        # before read.json: the shortest name is the plain reply, and
        # SEDIMENT_KIT_FIXTURE picks another.
        with tempfile.TemporaryDirectory() as tmp:
            contract = os.path.join(tmp, "contract")
            shutil.copytree(os.path.join(ROOT, "contract"), contract)
            with open(os.path.join(FIXTURES, "read.json"), encoding="utf-8") as handle:
                plain = json.load(handle)
            for name in ("read-kit-one", "read-kit-one-more"):
                with open(os.path.join(contract, "fixtures", name + ".json"), "w", encoding="utf-8") as handle:
                    json.dump(plain, handle)
            log = os.path.join(tmp, "calls.jsonl")
            call = [*plain["argv"][1:], "--no-launch"]
            fake(call, log=log, contract=contract)
            fake(call, log=log, contract=contract, fixture="read-kit-one-more")
            # A fixture that records another call doesn't answer this one.
            fake(call, log=log, contract=contract, fixture="search")
            with open(log, encoding="utf-8") as handle:
                answered = [json.loads(line)["fixture"] for line in handle]
        self.assertEqual(answered, ["read", "read-kit-one-more", "read"])

    def test_a_page_with_no_fixture_has_the_keys_this_contract_gives(self):
        # The kit makes up the text of a page no fixture reads. Where the
        # contract offers read_shown, so does that reply.
        with tempfile.TemporaryDirectory() as tmp:
            contract = os.path.join(tmp, "contract")
            shutil.copytree(os.path.join(ROOT, "contract"), contract)
            with open(os.path.join(FIXTURES, "read-another-artifact.json"), encoding="utf-8") as handle:
                call = json.load(handle)["argv"][1:]
            os.remove(os.path.join(contract, "fixtures", "read-another-artifact.json"))
            version = os.path.join(contract, "fixtures", "version.json")
            with open(version, encoding="utf-8") as handle:
                recorded = json.load(handle)
            for features, wanted in ((["search", "find", "read"], False),
                                     (["search", "find", "read", "read_shown"], True)):
                recorded["stdout"]["features"] = features
                with open(version, "w", encoding="utf-8") as handle:
                    json.dump(recorded, handle)
                reply = json.loads(fake(call, contract=contract).stdout)
                self.assertIn("the kit has no fixture", reply["text"]["content"])
                self.assertEqual(("shown" in reply, "saved" in reply), (wanted, wanted), features)

    def test_older_lacks_read(self):
        reply = json.loads(fake(["--version", "--json"], "older").stdout)
        self.assertEqual([f for f in reply["features"] if f.split("_")[0] == "read"], [])

    def test_not_installed_answers_as_a_missing_command(self):
        # The checker takes `sediment` off PATH; a call that reaches the fake
        # by path anyway gets what a shell says for a missing command.
        with tempfile.TemporaryDirectory() as tmp:
            log = os.path.join(tmp, "calls.jsonl")
            done = fake(["--version", "--json"], "not-installed", log=log)
            with open(log, encoding="utf-8") as handle:
                calls = [json.loads(line) for line in handle]
        self.assertEqual(done.returncode, 127)
        self.assertEqual(done.stdout, "")
        self.assertIn("command not found", done.stderr)
        self.assertEqual(calls[0]["exit_code"], 127)

    def test_empty_has_nothing(self):
        reply = json.loads(fake(["search", "quarterly", "--json", "--no-launch"], "empty").stdout)
        self.assertEqual(reply["search"]["rows"], [])

    def test_records_each_call_as_one_json_line(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = os.path.join(tmp, "calls.jsonl")
            fake(["--version", "--json"], log=log)
            fake(["read", "nonsense", "--json", "--no-launch"], log=log)
            with open(log, encoding="utf-8") as handle:
                calls = [json.loads(line) for line in handle]
        self.assertEqual(calls, [
            {"argv": ["sediment", "--version", "--json"], "scenario": "ok", "exit_code": 0, "fixture": "version"},
            {"argv": ["sediment", "read", "nonsense", "--json", "--no-launch"], "scenario": "ok",
             "exit_code": 1, "fixture": "read-not-a-reference"},
        ])


GOOD = """
import json, subprocess, sys
def run(*args):
    try:
        done = subprocess.run(["sediment", *args], capture_output=True, encoding="utf-8")
    except FileNotFoundError:
        print("Sediment's command isn't installed.")
        sys.exit(0)
    return done.returncode, done.stdout, done.stderr
code, out, err = run("--version", "--json")
code, out, err = run("search", "quarterly", "--json", "--no-launch")
if code != 0:
    print("Sediment isn't running.")
else:
    rows = json.loads(out)["search"]["rows"]
    if rows:
        code, out, err = run("read", rows[0]["link"], "--json", "--no-launch")
        print(json.loads(out)["text"]["content"] if code == 0 else json.loads(err)["error"]["message"])
"""


class CheckIntegration(unittest.TestCase):
    def sample(self, code, test_extra=None, manifest_test=True, files=None, args=(), path=None):
        """A sample integration in a temporary folder; returns the checker's run.

        `args` go to the checker after the folder; `path` goes first on its PATH.
        """
        tmp = tempfile.mkdtemp(prefix="kit-sample-")
        self.addCleanup(lambda: subprocess.run(["rm", "-rf", tmp]))
        folder = os.path.join(tmp, "sample")
        os.mkdir(folder)
        with open(os.path.join(folder, "sample.py"), "w", encoding="utf-8") as handle:
            handle.write(textwrap.dedent(code))
        for name, body in (files or {}).items():
            with open(os.path.join(folder, name), "w", encoding="utf-8") as handle:
                handle.write(body)
        manifest = {"name": "sample"}
        if manifest_test:
            manifest["test"] = {"command": f"{shlex.quote(sys.executable)} sample.py", **(test_extra or {})}
        with open(os.path.join(folder, "integration.json"), "w", encoding="utf-8") as handle:
            json.dump(manifest, handle)
        env = dict(os.environ)
        if path:
            env["PATH"] = path + os.pathsep + env.get("PATH", "")
        return subprocess.run([sys.executable, CHECK, folder, *args], capture_output=True, encoding="utf-8",
                              env=env)

    def assertFailsWith(self, done, rule):
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn(rule, done.stdout)

    def test_a_good_sample_passes(self):
        done = self.sample(GOOD)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("ok: every rule kept", done.stdout)
        for scenario in ("ok", "empty", "not-installed", "not-running", "older", "different-versions"):
            self.assertIn(f"  {scenario} ", done.stdout)

    def test_the_template_passes(self):
        done = subprocess.run([sys.executable, CHECK, os.path.join(ROOT, "template")],
                              capture_output=True, encoding="utf-8")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)

    def test_without_a_test_it_is_checked_structurally_only(self):
        done = self.sample(GOOD, manifest_test=False)
        self.assertEqual(done.returncode, 0)
        self.assertIn("checked structurally only", done.stdout)

    def test_a_call_without_no_launch_fails(self):
        done = self.sample(GOOD.replace('"quarterly", "--json", "--no-launch"', '"quarterly", "--json"'))
        self.assertFailsWith(done, "pass --no-launch unless the person asked to open Sediment")

    def test_opening_sediment_on_purpose_is_declared(self):
        done = self.sample(GOOD.replace('"quarterly", "--json", "--no-launch"', '"quarterly", "--json"'),
                           test_extra={"opens_sediment": True})
        self.assertEqual(done.returncode, 0, done.stdout)

    def test_a_command_outside_the_contract_fails(self):
        done = self.sample(GOOD + '\nrun("list", "--json", "--no-launch")\n')
        self.assertFailsWith(done, "call only the contract's commands: --version, search, find and read, with --json")

    def test_asking_for_the_archive_fails(self):
        done = self.sample(GOOD + '\nrun("search", "--archived", "plan", "--json", "--no-launch")\n')
        self.assertFailsWith(done, "show the Shelf first, the Archive only when the person asks, never the Trash")

    def test_searching_shelf_first_passes(self):
        done = self.sample(GOOD.replace('"quarterly", "--json", "--no-launch"',
                                        '"quarterly", "--shelf-first", "--json", "--no-launch"'))
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("ok: every rule kept", done.stdout)

    def test_a_path_into_sediments_files_fails(self):
        done = self.sample(GOOD + '\nimport os\nos.path.exists(os.path.expanduser('
                           '"~/Library/Containers/com.unfussysoftware.Sediment/Data"))\n')
        self.assertFailsWith(done, "reach the shelf only through the sediment command, "
                                   "never the shelf folder or Sediment's files")

    def test_a_path_into_sediments_files_in_a_call_fails(self):
        # Built at run time, so only the recorded call shows it, not the code.
        done = self.sample(GOOD + '\nrun("read", "/Users/me/Shelf/" + "." + "sediment/meta/x.json", "--json", '
                                  '"--no-launch")\n')
        self.assertFailsWith(done, "reach the shelf only through the sediment command, never the shelf folder "
                                   "or Sediment's files: `sediment read /Users/me/Shelf/.sediment/meta/x.json "
                                   "--json --no-launch`: a path into Sediment's own files")
        self.assertNotIn("sample.py:", done.stdout)

    def test_a_crash_when_not_running_fails(self):
        crash = GOOD.replace('if code != 0:\n    print("Sediment isn\'t running.")\nelse:', 'if True:')
        done = self.sample(crash)
        self.assertFailsWith(done, "handle “Sediment isn't running” with a plain line, never a crash")

    def test_not_installed_hides_every_sediment_but_keeps_the_runtimes(self):
        # A machine with Sediment installed: a real `sediment` on PATH, in a
        # folder that holds python3 too, as /usr/local/bin or Homebrew's might.
        real = tempfile.mkdtemp(prefix="kit-real-")
        self.addCleanup(lambda: subprocess.run(["rm", "-rf", real]))
        for name, body in (("sediment", "echo real sediment\n"),
                           ("python3", f'exec {shlex.quote(sys.executable)} "$@"\n')):
            with open(os.path.join(real, name), "w", encoding="utf-8") as handle:
                handle.write("#!/bin/sh\n" + body)
            os.chmod(os.path.join(real, name), 0o755)
        probe = """
            import os, shutil, subprocess, sys
            if os.environ["SEDIMENT_KIT_SCENARIO"] == "not-installed":
                if shutil.which("sediment"):
                    sys.exit("sediment is still on PATH: " + shutil.which("sediment"))
                if subprocess.run(["python3", "-c", "pass"]).returncode != 0:
                    sys.exit("python3 isn't reachable")
            """
        done = self.sample(textwrap.dedent(probe) + GOOD, args=["--scenario", "not-installed"], path=real)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("not-installed", done.stdout)

    def test_a_crash_when_not_installed_fails(self):
        done = self.sample(GOOD.replace("except FileNotFoundError:", "except PermissionError:"))
        self.assertFailsWith(done, "handle “Sediment's command isn't installed” with a plain line, never a crash")

    def test_a_crash_on_an_older_sediment_fails(self):
        crash = GOOD.replace('if code == 0 else json.loads(err)["error"]["message"]', '')
        done = self.sample(crash)
        self.assertFailsWith(done, "handle “this Sediment is older than the contract I need” "
                                   "with a plain line, never a crash")

    def test_a_failing_test_fails(self):
        done = self.sample(GOOD + "\nraise SystemExit(3)\n")
        self.assertFailsWith(done, "the integration's own test passes in every scenario")


if __name__ == "__main__":
    unittest.main()
