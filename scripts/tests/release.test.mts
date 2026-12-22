import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DecisionNeeded,
  buildPrBody,
  bumpVersion,
  createContext,
  cutChangelog,
  findSections,
  hasEntries,
  isReleaseFile,
  main,
  pinSandboxMajor,
  readChangelogSection,
} from "../release.mts";
import {
  createTempDir,
  repoRoot,
  writeJsonFile,
  writeTextFile,
} from "./test-helpers.mts";
import type { ReleaseContext } from "../release.mts";

const CHANGELOG_HEADER = "# Changelog\n\n";
const SANDBOX = "examples/src/samples/Demo/sandbox/package.json";

const gitIn = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const readText = (repo: string, file: string) =>
  readFileSync(path.join(repo, file), "utf8");

const changelog = (unreleased: string) =>
  `${CHANGELOG_HEADER}## [Unreleased]\n${unreleased}\n## [2.6.1] - 2026-10-31\n### Fixed\n- old fix\n`;

const templates = new Map<string, string>();

/** Builds a pair of repositories once per `key` and returns a fresh copy of it each time. */
const copyRepos = (key: string, build: (root: string) => void) => {
  const root = createTempDir();
  let template = templates.get(key);

  if (!template) {
    template = mkdtempSync(path.join(os.tmpdir(), "lwc-release-template-"));
    templates.set(key, template);
    build(template);
  }
  cpSync(template, root, { recursive: true });

  return { repo: path.join(root, "repo"), remote: path.join(root, "remote.git") };
};

const setupRepos = (unreleased = "### Fixed\n- new fix\n") =>
  copyRepos(`main:${unreleased}`, root => {
    const repo = path.join(root, "repo");

    gitIn(root, "init", "--quiet", "--bare", "-b", "main", "remote.git");
    gitIn(root, "init", "--quiet", "-b", "main", repo);
    writeJsonFile(path.join(repo, "lib/package.json"), { version: "2.6.1" });
    writeJsonFile(path.join(repo, "lib/jsr.json"), { version: "2.6.1" });
    writeTextFile(path.join(repo, "lib/CHANGELOG.md"), changelog(unreleased));
    writeJsonFile(path.join(repo, SANDBOX), {
      name: "lightweight-charts-react-components-demo",
      dependencies: { "lightweight-charts-react-components": "^2" },
    });
    gitIn(repo, "add", ".");
    gitIn(repo, "commit", "--quiet", "-m", "chore: v2.6.1");
    gitIn(repo, "tag", "-a", "v2.6.1", "-m", "release v2.6.1");
    // Relative, so a copy uses its own remote.
    gitIn(repo, "remote", "add", "origin", "../remote.git");
    gitIn(repo, "push", "--quiet", "origin", "main", "--tags");
    gitIn(repo, "branch", "--quiet", "--set-upstream-to", "origin/main");
  });

const PR_URL = "https://example.test/pull/1";

const readVersionOf = (repo: string, file: string) =>
  (JSON.parse(readText(repo, file)) as { version: string }).version;

const runRelease = (
  repo: string,
  argv: string[],
  {
    published = false,
    openPr = "",
    overrides = {},
  }: { published?: boolean; openPr?: string; overrides?: Partial<ReleaseContext> } = {}
) => {
  const lines: string[] = [];
  const gh = vi.fn((args: string[], _input?: string) => {
    if (args[1] === "create") return `${PR_URL}\n`;
    if (args[1] === "list") return openPr;
    return "";
  });

  main(argv, {
    repo,
    today: "2026-11-09",
    log: line => lines.push(line),
    checkVersions: () => {},
    isPublished: () => published,
    bumpVersionFiles: bump => {
      const file = path.join(repo, "lib/package.json");
      const pkg = JSON.parse(readFileSync(file, "utf8")) as { version: string };
      writeJsonFile(file, { ...pkg, version: bumpVersion(pkg.version, bump) });
    },
    gh,
    ...overrides,
  });

  return { output: lines.join("\n"), gh };
};

const commitFile = (repo: string, file: string, message: string) => {
  writeTextFile(path.join(repo, file), `${message}\n`);
  gitIn(repo, "add", file);
  gitIn(repo, "commit", "--quiet", "-m", message);
};

const editChangelog = (repo: string, from: string, to: string) =>
  writeTextFile(
    path.join(repo, "lib/CHANGELOG.md"),
    readText(repo, "lib/CHANGELOG.md").replace(from, () => to)
  );

/** Sets up a repo with extra files on `main` and a prepared, uncommitted v2.7.0 release. */
const setupPrepared = (files: string[] = []) =>
  copyRepos(`prepared:${files.join()}`, root => {
    cpSync(path.dirname(setupRepos().repo), root, { recursive: true });
    const repo = path.join(root, "repo");

    for (const file of files) commitFile(repo, file, `chore: add ${file}`);
    gitIn(repo, "push", "--quiet", "origin", "main");
    runRelease(repo, ["prepare", "minor"]);
  });

/** Sets up a v2.7.0 release that is committed and pushed. */
const setupPushed = () =>
  copyRepos("pushed", root => {
    cpSync(path.dirname(setupPrepared().repo), root, { recursive: true });
    const repo = path.join(root, "repo");

    runRelease(repo, ["commit"]);
    runRelease(repo, ["pr"]);
  });

/** Pushes a commit from another clone, as a teammate would. */
const pushFromElsewhere = (remote: string, branch: string, file: string) => {
  const clone = path.join(createTempDir(), "clone");

  gitIn(path.dirname(clone), "clone", "--quiet", "--branch", branch, remote, clone);
  commitFile(clone, file, `feat: ${file}`);
  gitIn(clone, "push", "--quiet", "origin", branch);

  return gitIn(clone, "rev-parse", "HEAD");
};

/** Runs `callback` with shell scripts in place of the named commands, first on PATH. */
const withCommands = <T,>(commands: Record<string, string>, callback: () => T) => {
  const bin = createTempDir();
  const originalPath = process.env.PATH;

  for (const [name, script] of Object.entries(commands)) {
    writeTextFile(path.join(bin, name), `#!/bin/sh\n${script}\n`);
    chmodSync(path.join(bin, name), 0o755);
  }

  try {
    process.env.PATH = `${bin}${path.delimiter}${originalPath}`;
    return callback();
  } finally {
    process.env.PATH = originalPath;
  }
};

beforeAll(() => {
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_AUTHOR_NAME", "Release Test");
  vi.stubEnv("GIT_AUTHOR_EMAIL", "release@example.test");
  vi.stubEnv("GIT_COMMITTER_NAME", "Release Test");
  vi.stubEnv("GIT_COMMITTER_EMAIL", "release@example.test");
});

afterAll(() => {
  for (const template of templates.values()) {
    rmSync(template, { recursive: true, force: true });
  }
  vi.unstubAllEnvs();
});

describe("release helpers", () => {
  it("bumps semver versions", () => {
    expect(bumpVersion("2.6.1", "patch")).toBe("2.6.2");
    expect(bumpVersion("2.6.1", "minor")).toBe("2.7.0");
    expect(bumpVersion("2.6.1", "major")).toBe("3.0.0");
    expect(bumpVersion("0.9.9", "patch")).toBe("0.9.10");
  });

  it.each(["2.6", "v2.6.1", "2.6.1-beta.1", "2.6.1.0", " 2.6.1", ""])(
    "refuses to bump %j",
    version => {
      expect(() => bumpVersion(version, "patch")).toThrow("Unsupported version format");
    }
  );

  it("moves unreleased entries under the new version", () => {
    const next = cutChangelog(changelog("### Fixed\n- new fix\n"), "2.7.0", "2026-11-09");

    expect(next).toBe(
      `${CHANGELOG_HEADER}## [Unreleased]\n\n## [2.7.0] - 2026-11-09\n### Fixed\n- new fix\n\n## [2.6.1] - 2026-10-31\n### Fixed\n- old fix\n`
    );
    expect(readChangelogSection(next ?? "", "2.7.0")).toBe(
      "## [2.7.0] - 2026-11-09\n### Fixed\n- new fix"
    );
  });

  it("ignores section headings inside fenced code", () => {
    const entries = "### Added\n- entry\n\n```md\n## [2.7.0]\n- example\n```\n\n- after";
    const next = cutChangelog(changelog(`${entries}\n`), "2.7.0", "2026-11-09") ?? "";

    expect(next).toBe(
      `${CHANGELOG_HEADER}## [Unreleased]\n\n## [2.7.0] - 2026-11-09\n${entries}\n\n## [2.6.1] - 2026-10-31\n### Fixed\n- old fix\n`
    );
    expect(readChangelogSection(next, "2.7.0")).toBe(
      `## [2.7.0] - 2026-11-09\n${entries}`
    );
  });

  it("still ends a section at the next heading when a fence is never closed", () => {
    const text = changelog("### Added\n- entry\n\n```md\n- example\n");

    expect(readChangelogSection(text, "Unreleased")).toBe(
      "## [Unreleased]\n### Added\n- entry\n\n```md\n- example"
    );
    expect(readChangelogSection(text, "2.6.1")).toBe(
      "## [2.6.1] - 2026-10-31\n### Fixed\n- old fix"
    );
  });

  it("returns undefined when there is nothing to release", () => {
    expect(cutChangelog(changelog(""), "2.7.0", "2026-11-09")).toBeUndefined();
    expect(cutChangelog(changelog("\n"), "2.7.0", "2026-11-09")).toBeUndefined();
  });

  it("merges late unreleased entries into an already cut section", () => {
    const tail = "## [2.6.1] - 2026-10-31\n### Fixed\n- older\n";
    const cut = `${CHANGELOG_HEADER}## [Unreleased]\n### Fixed\n- late fix\n- old fix\n### Added\n- new api\n\n## [2.7.0] - 2026-11-09\n### Fixed\n- old fix\n\n${tail}`;

    expect(cutChangelog(cut, "2.7.0", "2026-11-10")).toBe(
      `${CHANGELOG_HEADER}## [Unreleased]\n\n## [2.7.0] - 2026-11-09\n### Fixed\n- old fix\n- late fix\n### Added\n- new api\n\n${tail}`
    );
  });

  it("cuts a changelog whose unreleased section is the last one", () => {
    expect(cutChangelog("## [Unreleased]\n- a\n", "1.0.0", "2026-01-01")).toBe(
      "## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n- a\n"
    );
    expect(() => cutChangelog("# Changelog\n", "1.0.0", "2026-01-01")).toThrow(
      'no "## [Unreleased]"'
    );
  });

  it("pins only the library dependency in sandboxes", () => {
    const json = `{"name": "lightweight-charts-react-components-x", "dependencies": {"lightweight-charts-react-components": "^2"}}`;

    expect(pinSandboxMajor(json, 3)).toBe(
      `{"name": "lightweight-charts-react-components-x", "dependencies": {"lightweight-charts-react-components": "^3"}}`
    );
  });

  it("leaves a sandbox without the library dependency as it is", () => {
    const json = '{ "dependencies": { "react": "^19" } }\n';

    expect(pinSandboxMajor(json, 3)).toBe(json);
  });

  it.each([
    "lib/package.json",
    "lib/jsr.json",
    "lib/src/version.ts",
    "lib/CHANGELOG.md",
    "lib/README.md",
    "package-lock.json",
    "MIGRATION.md",
    "SECURITY.md",
    "CONTRIBUTING.md",
    "examples/README.md",
    SANDBOX,
    "skills/demo/SKILL.md",
  ])("accepts %s in a release commit", file => {
    expect(isReleaseFile(file)).toBe(true);
  });

  it.each([
    "lib/src/index.ts",
    "package.json",
    "examples/package.json",
    "examples/package-lock.json",
    "examples/lib/package.json",
    "lib/package.json.bak",
    "examples/src/samples/Demo/nested/sandbox/package.json",
    "examples/src/samples/Demo/sandbox/index.tsx",
    ".agents/skills/release-manager/SKILL.md",
    "skills",
  ])("keeps %s out of a release commit", file => {
    expect(isReleaseFile(file)).toBe(false);
  });

  it("builds the PR body from the release steps only", () => {
    const body = buildPrBody("2.7.0");

    expect(body).toContain(
      "Release `v2.7.0`.\n\n1. Tag `v2.7.0` on the `chore: v2.7.0` commit."
    );
    expect(body).toContain("merge this PR with **Create a merge commit**");
    expect(body).toContain("the `[2.7.0]` section of `lib/CHANGELOG.md`");
  });
});

describe("changelog sections", () => {
  const names = (text: string) => findSections(text).map(({ name }) => name);

  it.each([
    ["a linked heading", "## [1.0.0](https://e.co) - d\n", ["1.0.0"]],
    ["a heading without a trailing newline", "## [1.0.0]", ["1.0.0"]],
    ["a fence in another fence", "````\n```\n## [x]\n````\n## [1.0.0]\n", ["1.0.0"]],
    ["an indented closing fence", "```\n## [x]\n   ```\n## [1.0.0]\n", ["1.0.0"]],
    ["a closing fence with spaces", "```\n## [x]\n``` \t\n## [1.0.0]\n", ["1.0.0"]],
    [
      "backticks at the end of a code line",
      "```\na ```\n## [x]\n```\n## [1.0.0]\n",
      ["1.0.0"],
    ],
    ["an info string inside a fence", "```\n```ts\n## [x]\n```\n## [1.0.0]\n", ["1.0.0"]],
    ["backticks at the end of a text line", "a ```\n## [1.0.0]\n```\n", ["1.0.0"]],
    ["a comment opener inside a line", "a <!--\n## [1.0.0]\n-->\n", ["1.0.0"]],
    ["a commented template", "<!--\n## [x]\n-->\n## [1.0.0]\n", ["1.0.0"]],
    ["a comment that is never closed", "<!--\n## [1.0.0]\n", ["1.0.0"]],
    ["inline code with three backticks", "```a```\n## [1.0.0]\n```b```\n", ["1.0.0"]],
    ["other headings", "# [a]\n### [b]\n## c\n##[d]\n ## [e]\n## [1.0.0]\n", ["1.0.0"]],
  ])("reads %s", (_name, text, expected) => {
    expect(names(text)).toEqual(expected);
  });

  it("keeps the offsets of the original text", () => {
    const text = "```\n## [x]\n```\n<!-- é -->\n## [1.0.0]\n- a\n";

    expect(findSections(text)).toEqual([
      { name: "1.0.0", start: text.indexOf("## [1.0.0]") },
    ]);
  });

  it.each([
    ["", false],
    ["\n  \n", false],
    ["### Added\n\n#### Sub\n", false],
    ["<!-- a\n- b\n-->\n", false],
    ["- a", true],
    ["plain text", true],
    ["#hashtag", true],
    ["- the # sign", true],
    ["  ### Added", false],
    ["<!-- a --> text", true],
    ["<!-- never closed", true],
  ])("tells whether %j has entries", (text, expected) => {
    expect(hasEntries(text)).toBe(expected);
  });
});

describe("cutting the changelog", () => {
  const TAIL = "## [2.6.1] - 2026-10-31\n### Fixed\n- older\n";
  const cut = (unreleased: string, current?: string) =>
    cutChangelog(
      `${CHANGELOG_HEADER}## [Unreleased]\n${unreleased}\n${current === undefined ? "" : `## [2.7.0] - 2026-11-09\n${current}\n`}${TAIL}`,
      "2.7.0",
      "2026-11-10"
    );
  const result = (body: string, date = "2026-11-09") =>
    `${CHANGELOG_HEADER}## [Unreleased]\n\n## [2.7.0] - ${date}\n${body}\n\n${TAIL}`;

  it.each([
    ["bare headings", "### Added\n\n### Fixed\n"],
    ["a comment", "<!-- add entries here -->\n"],
  ])("has nothing to release when there are only %s", (_name, unreleased) => {
    expect(cut(unreleased)).toBeUndefined();
    expect(cut(unreleased, "### Fixed\n- a\n")).toBeUndefined();
  });

  it("drops headings without entries from the new section", () => {
    expect(cut("### Added\n\n### Fixed\n- a\n\n### Removed\n")).toBe(
      result("### Fixed\n- a", "2026-11-10")
    );
  });

  it("keeps the text before the first heading and replacement patterns", () => {
    const entries = "Intro.\n\n### Fixed\n- a $& b $1 c $$ d `$'`";

    expect(cut(`${entries}\n`)).toBe(result(entries, "2026-11-10"));
  });

  it.each([
    [
      "replacement patterns",
      "### Fixed\n- b $& $1 $$ $'\n",
      "### Fixed\n- a\n",
      "### Fixed\n- a\n- b $& $1 $$ $'",
    ],
    [
      "a nested line that another entry also has",
      "### Fixed\n- b\n  - see docs\n",
      "### Fixed\n- a\n  - see docs\n",
      "### Fixed\n- a\n  - see docs\n- b\n  - see docs",
    ],
    [
      "a code example with blank lines",
      "### Added\n- b\n\n  ```ts\n  one();\n\n  two();\n  ```\n",
      "### Added\n- a\n\n  ```ts\n  zero();\n  ```\n",
      "### Added\n- a\n\n  ```ts\n  zero();\n  ```\n- b\n\n  ```ts\n  one();\n\n  two();\n  ```",
    ],
    [
      "a heading inside a code example",
      "### Added\n- b\n\n```md\n### Fixed\n- example\n```\n",
      "### Fixed\n- a\n",
      "### Fixed\n- a\n### Added\n- b\n\n```md\n### Fixed\n- example\n```",
    ],
    [
      "entries without a heading, which go first",
      "- b\n",
      "### Fixed\n- a\n",
      "- b\n### Fixed\n- a",
    ],
    [
      "a paragraph, which must not continue the entry above",
      "### Fixed\nMore details.\n",
      "### Fixed\n- a\n",
      "### Fixed\n- a\n\nMore details.",
    ],
    ["entries into a bare section", "### Fixed\n- b\n", "", "### Fixed\n- b"],
    [
      "numbered and starred entries",
      "### Fixed\n10. a\n11) d\n* c\n",
      "### Fixed\n10. a\n* b\n",
      "### Fixed\n10. a\n* b\n11) d\n* c",
    ],
    [
      "an entry that mentions a heading",
      "### Fixed\n- b ### Added\n- c\n",
      "### Fixed\n- a\n",
      "### Fixed\n- a\n- b ### Added\n- c",
    ],
    [
      "two groups with the same heading",
      "### Fixed\n- b\n\n### Fixed \n- c\n",
      "### Fixed\n- a\n",
      "### Fixed\n- a\n- b\n- c",
    ],
    [
      "only entries that are new",
      "### Fixed\n- a\n  - detail\n- b\n\n### Added\n",
      "### Fixed\n- a\n  - detail\n",
      "### Fixed\n- a\n  - detail\n- b",
    ],
    [
      "an entry that differs only in its details",
      "### Fixed\n- a\n  - new detail\n",
      "### Fixed\n- a\n",
      "### Fixed\n- a\n- a\n  - new detail",
    ],
  ])("merges %s", (_name, unreleased, current, expected) => {
    expect(cut(unreleased, current)).toBe(result(expected));
  });

  it("does not reformat the entries that are already in the section", () => {
    const current = "Intro.\n\n### Added\n\n- a\n\n  text\n\n\n### Fixed\n- b\n";

    expect(cut("### Added\n- c\n", current)).toBe(
      result("Intro.\n\n### Added\n\n- a\n\n  text\n- c\n\n\n### Fixed\n- b")
    );
  });

  it("has nothing left to cut after a merge", () => {
    const merged = cut("### Fixed\n- b\n", "### Fixed\n- a\n") ?? "";

    expect(cutChangelog(merged, "2.7.0", "2026-11-11")).toBeUndefined();
  });

  it("finds [Unreleased] below another section", () => {
    expect(
      cutChangelog("## [Notes]\n- n\n\n## [Unreleased]\n- a\n", "2.7.0", "2026-11-09")
    ).toBe("## [Notes]\n- n\n\n## [Unreleased]\n\n## [2.7.0] - 2026-11-09\n- a\n");
  });

  it("does not merge into a section whose version only looks the same", () => {
    const text = `## [Unreleased]\n- new\n\n## [2.7.0-beta.1] - d\n- beta\n`;

    expect(cutChangelog(text, "2.7.0", "2026-11-09")).toBe(
      "## [Unreleased]\n\n## [2.7.0] - 2026-11-09\n- new\n\n## [2.7.0-beta.1] - d\n- beta\n"
    );
  });
});

describe("release prepare", () => {
  it("creates the release branch from origin/main and is safe to rerun", () => {
    const { repo } = setupRepos();
    const { output } = runRelease(repo, ["prepare", "minor"]);

    expect(output).toContain("release: v2.7.0 (minor from 2.6.1)");
    expect(output).toContain("branch: release-v2.7.0 (created from origin/main)");
    expect(output).toContain("changelog: added [2.7.0] - 2026-11-09");
    expect(output).toContain("version files: 2.6.1 -> 2.7.0");
    expect(output).toContain("sandboxes: already ^2");
    expect(gitIn(repo, "branch", "--show-current")).toBe("release-v2.7.0");
    // No upstream: `git config --get` exits non-zero for a missing key.
    expect(() => gitIn(repo, "config", "--get", "branch.release-v2.7.0.merge")).toThrow();

    const rerun = runRelease(repo, ["prepare", "minor"]).output;
    expect(rerun).toContain("branch: release-v2.7.0 (resumed)");
    expect(rerun).toContain("changelog: [2.7.0] already present");
    expect(rerun).toContain("version files: already 2.7.0");
    expect(readText(repo, "lib/CHANGELOG.md").match(/## \[2\.7\.0\]/g)).toHaveLength(1);
  });

  it("pins sandbox dependencies on a major release", () => {
    const { repo } = setupRepos();

    expect(runRelease(repo, ["prepare", "major"]).output).toContain(
      "sandboxes: pinned 1 file(s) to ^3"
    );
    expect(readText(repo, SANDBOX)).toContain(
      '"lightweight-charts-react-components": "^3"'
    );
  });

  it("asks before reusing a feature branch and supports rename and new", () => {
    const { repo } = setupRepos();
    gitIn(repo, "switch", "--quiet", "-c", "feature");
    commitFile(repo, "lib/src/feature.ts", "feat: feature");

    expect(() => runRelease(repo, ["prepare", "patch"])).toThrow(DecisionNeeded);
    expect(() => runRelease(repo, ["prepare", "patch"])).toThrow("--branch rename");

    runRelease(repo, ["prepare", "patch", "--branch", "new"]);
    expect(gitIn(repo, "branch", "--show-current")).toBe("release-v2.6.2");
    expect(gitIn(repo, "log", "--format=%s", "-1", "release-v2.6.2")).toBe(
      "chore: v2.6.1"
    );

    gitIn(repo, "stash", "--include-untracked", "--quiet");
    gitIn(repo, "switch", "--quiet", "feature");
    gitIn(repo, "branch", "--quiet", "-D", "release-v2.6.2");
    const { output } = runRelease(repo, ["prepare", "patch", "--branch", "rename"]);

    expect(output).toContain("branch: release-v2.6.2 (renamed from 'feature')");
    expect(gitIn(repo, "log", "--format=%s", "-1")).toBe("feat: feature");
    expect(gitIn(repo, "branch", "--list", "feature")).toBe("");
  });

  it("blocks commit on late unreleased entries until prepare merges them", () => {
    const { repo } = setupRepos();
    runRelease(repo, ["prepare", "minor"]);
    writeTextFile(
      path.join(repo, "lib/CHANGELOG.md"),
      readText(repo, "lib/CHANGELOG.md").replace(
        "## [Unreleased]\n",
        "## [Unreleased]\n### Fixed\n- late fix\n"
      )
    );

    expect(() => runRelease(repo, ["commit"])).toThrow(
      "entries under [Unreleased] that would miss v2.7.0"
    );
    expect(runRelease(repo, ["prepare", "minor"]).output).toContain(
      "changelog: merged new [Unreleased] entries into [2.7.0]"
    );
    expect(readText(repo, "lib/CHANGELOG.md")).toContain(
      "## [Unreleased]\n\n## [2.7.0] - 2026-11-09\n### Fixed\n- new fix\n- late fix\n"
    );
    expect(runRelease(repo, ["commit"]).output).toContain("chore: v2.7.0 (created)");
  });

  it("re-applies a version bump that was interrupted after lib/package.json", () => {
    const { repo } = setupRepos();
    let runs = 0;
    const overrides: Partial<ReleaseContext> = {
      // Mimics `npm run version`: lib/package.json first, then the other version files.
      bumpVersionFiles: bump => {
        runs += 1;
        const next = bumpVersion(readVersionOf(repo, "lib/package.json"), bump);
        writeJsonFile(path.join(repo, "lib/package.json"), { version: next });
        if (runs === 1) throw new Error("prettier: command not found");
        writeJsonFile(path.join(repo, "lib/jsr.json"), { version: next });
      },
      checkVersions: () => {
        if (
          readVersionOf(repo, "lib/jsr.json") !== readVersionOf(repo, "lib/package.json")
        ) {
          throw new Error("lib/jsr.json does not match package.json version");
        }
      },
    };

    expect(() => runRelease(repo, ["prepare", "minor"], { overrides })).toThrow(
      "prettier: command not found"
    );
    expect(readVersionOf(repo, "lib/package.json")).toBe("2.7.0");
    expect(readVersionOf(repo, "lib/jsr.json")).toBe("2.6.1");

    expect(runRelease(repo, ["prepare", "minor"], { overrides }).output).toContain(
      "version files: 2.6.1 -> 2.7.0 re-applied"
    );
    expect(readVersionOf(repo, "lib/package.json")).toBe("2.7.0");
    expect(readVersionOf(repo, "lib/jsr.json")).toBe("2.7.0");

    expect(runRelease(repo, ["prepare", "minor"], { overrides }).output).toContain(
      "version files: already 2.7.0"
    );
    expect(runs).toBe(2);
  });

  it("lists commits when the unreleased section is empty", () => {
    const { repo } = setupRepos("");
    commitFile(repo, "lib/src/fix.ts", "fix: something");
    gitIn(repo, "push", "--quiet", "origin", "main");

    expect(() => runRelease(repo, ["prepare", "patch"])).toThrow(
      /nothing under \[Unreleased\][\s\S]*- fix: something/
    );
  });

  it("refuses a version that is already tagged", () => {
    const { repo } = setupRepos();
    gitIn(repo, "tag", "-a", "v2.6.2", "-m", "release v2.6.2");

    expect(() => runRelease(repo, ["prepare", "patch"])).toThrow(
      "Tag v2.6.2 already exists"
    );
  });

  it("refuses a version that is tagged only on origin, but resumes a tagged release", () => {
    const { repo, remote } = setupRepos();
    gitIn(remote, "tag", "v2.6.2", "main");

    expect(() => runRelease(repo, ["prepare", "patch"])).toThrow(
      "Tag v2.6.2 already exists outside release-v2.6.2. Choose another bump."
    );
    expect(gitIn(repo, "branch", "--show-current")).toBe("main");

    const pushed = setupPushed();
    runRelease(pushed.repo, ["tag"]);
    expect(runRelease(pushed.repo, ["prepare", "minor"]).output).toContain("(resumed)");
  });

  it("carries uncommitted release files from main into the release branch", () => {
    const { repo } = setupRepos();
    editChangelog(repo, "- new fix", "- new fix\n- uncommitted fix");

    runRelease(repo, ["prepare", "minor"]);
    expect(readChangelogSection(readText(repo, "lib/CHANGELOG.md"), "2.7.0")).toBe(
      "## [2.7.0] - 2026-11-09\n### Fixed\n- new fix\n- uncommitted fix"
    );
  });

  it.each(["notes.txt", "skills/untracked.md"])(
    "refuses to take the untracked %s from main",
    file => {
      const { repo } = setupRepos();
      writeTextFile(path.join(repo, file), "text\n");

      expect(() => runRelease(repo, ["prepare", "minor"])).toThrow(
        `Uncommitted non-release files on main: ${file}.`
      );
      expect(gitIn(repo, "branch", "--list", "release-*")).toBe("");
    }
  );

  it("refuses unpushed commits on main and a detached HEAD", () => {
    const { repo } = setupRepos();
    commitFile(repo, "lib/src/local.ts", "feat: local");

    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow(
      "Local main has commits that are not on origin/main"
    );
    gitIn(repo, "switch", "--quiet", "--detach");
    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow("HEAD is detached");
    expect(gitIn(repo, "branch", "--list", "release-*")).toBe("");
  });

  it("starts from origin/main even when local main is behind", () => {
    const { repo, remote } = setupRepos();
    const latest = pushFromElsewhere(remote, "main", "lib/src/other.ts");

    runRelease(repo, ["prepare", "minor"]);
    expect(gitIn(repo, "rev-parse", "HEAD")).toBe(latest);
  });

  it("switches to an existing release branch only from a clean worktree", () => {
    const { repo } = setupPrepared();
    runRelease(repo, ["commit"]);
    gitIn(repo, "switch", "--quiet", "main");
    editChangelog(repo, "- new fix", "- edited on main");

    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow(
      "release-v2.7.0 already exists. Commit or stash the 1 changed file(s) on 'main'"
    );
    gitIn(repo, "restore", ".");
    expect(runRelease(repo, ["prepare", "minor"]).output).toContain(
      "branch: release-v2.7.0 (switched to existing release-v2.7.0)"
    );
  });

  it("checks out a release branch that exists only on origin", () => {
    const { repo } = setupPushed();
    const head = gitIn(repo, "rev-parse", "HEAD");
    gitIn(repo, "switch", "--quiet", "main");
    gitIn(repo, "branch", "--quiet", "-D", "release-v2.7.0");
    gitIn(repo, "update-ref", "-d", "refs/remotes/origin/release-v2.7.0");

    const { output } = runRelease(repo, ["prepare", "minor"]);
    expect(output).toContain("switched to existing release-v2.7.0");
    expect(output).toContain("changed: none");
    expect(gitIn(repo, "rev-parse", "HEAD")).toBe(head);
    expect(gitIn(repo, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe(
      "origin/release-v2.7.0"
    );
  });

  it("fast-forwards a branch without commits and stops on one that diverged", () => {
    const { repo, remote } = setupPrepared();
    const latest = pushFromElsewhere(remote, "main", "lib/src/first.ts");

    expect(runRelease(repo, ["prepare", "minor"]).output).toContain(
      "sync: fast-forwarded to origin/main"
    );
    expect(gitIn(repo, "rev-parse", "HEAD")).toBe(latest);

    runRelease(repo, ["commit"]);
    pushFromElsewhere(remote, "main", "lib/src/second.ts");
    pushFromElsewhere(remote, "main", "lib/src/third.ts");
    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow(
      "release-v2.7.0 is 2 commit(s) behind origin/main and has its own commits"
    );
  });

  it("describes the feature branch in the decision and mentions its remote", () => {
    const { repo } = setupRepos();
    gitIn(repo, "switch", "--quiet", "-c", "feature");
    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow(
      "commits not on origin/main: none\nuncommitted files: 0"
    );

    commitFile(repo, "lib/src/feature.ts", "feat: feature");
    gitIn(repo, "push", "--quiet", "-u", "origin", "feature");
    editChangelog(repo, "- new fix", "- edited fix");
    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow(
      /commits not on origin\/main:\n {2}[0-9a-f]+ feat: feature\nuncommitted files: 1/
    );
    expect(() => runRelease(repo, ["prepare", "minor", "--branch", "new"])).toThrow(
      "Commit or stash the 1 changed file(s) on 'feature' before --branch new"
    );

    expect(runRelease(repo, ["prepare", "minor", "--branch", "rename"]).output).toContain(
      "renamed from 'feature'; origin/feature and any PR from it stay open"
    );
    // A later plain push must not go to the old remote branch.
    expect(() => gitIn(repo, "config", "--get", "branch.release-v2.7.0.merge")).toThrow();
    expect(readText(repo, "lib/CHANGELOG.md")).toContain("- edited fix");
  });

  it("refuses version files from another bump", () => {
    const { repo } = setupRepos();
    writeJsonFile(path.join(repo, "lib/package.json"), { version: "2.9.0" });

    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow(
      "lib/package.json is 2.9.0; expected 2.6.1 (to bump) or 2.7.0"
    );
  });

  it("restores only the top-level version before it re-applies a bump", () => {
    const { repo } = setupPrepared();
    const text = '{\n  "config": { "version": "9.9.9" },\n  "version":   "2.7.0"\n}\n';
    writeTextFile(path.join(repo, "lib/package.json"), text);
    let seen = "";

    runRelease(repo, ["prepare", "minor"], {
      overrides: {
        checkVersions: () => {
          if (!seen) throw new Error("out of sync");
        },
        bumpVersionFiles: () => {
          seen = readText(repo, "lib/package.json");
          writeTextFile(path.join(repo, "lib/package.json"), text);
        },
      },
    });
    expect(seen).toBe(text.replace("2.7.0", "2.6.1"));
  });

  it("fails when the version files stay out of sync", () => {
    const { repo } = setupRepos();
    const checkVersions = () => {
      throw new Error("lib/jsr.json does not match");
    };

    expect(() =>
      runRelease(repo, ["prepare", "minor"], { overrides: { checkVersions } })
    ).toThrow("lib/jsr.json does not match");
  });

  it("skips samples without a sandbox and a repo without samples", () => {
    const { repo } = setupRepos();
    commitFile(repo, "examples/src/samples/Plain/index.tsx", "docs: sample");
    commitFile(repo, "examples/src/samples/index.ts", "docs: index");
    gitIn(repo, "push", "--quiet", "origin", "main");
    expect(runRelease(repo, ["prepare", "major"]).output).toContain("pinned 1 file(s)");

    const other = setupRepos().repo;
    gitIn(other, "rm", "--quiet", "-r", "examples");
    gitIn(other, "commit", "--quiet", "-m", "chore: remove examples");
    gitIn(other, "push", "--quiet", "origin", "main");
    expect(runRelease(other, ["prepare", "major"]).output).toContain(
      "sandboxes: already ^3"
    );
  });

  it("rejects bad arguments", () => {
    const { repo } = setupRepos();

    expect(() => runRelease(repo, ["prepare", "huge"])).toThrow("major, minor or patch");
    expect(() => runRelease(repo, ["prepare", "patch", "--branch", "x"])).toThrow(
      "--branch must be rename or new"
    );
    expect(() => runRelease(repo, ["prepare", "patch", "extra"])).toThrow(
      "Unexpected arguments"
    );
    expect(() => runRelease(repo, ["publish"])).toThrow("Usage:");
    expect(() => runRelease(repo, [])).toThrow("Usage:");
    expect(() => runRelease(repo, ["prepare"])).toThrow("major, minor or patch");
    expect(() => runRelease(repo, ["prepare", "patch", "--branch"])).toThrow(
      "--branch needs a value"
    );
    expect(() => runRelease(repo, ["--repo", "--force"])).toThrow("--repo needs a value");
    expect(() => runRelease(repo, ["commit", "--force"])).toThrow(
      "Unexpected arguments: --force"
    );
    expect(() => runRelease(repo, ["tag", "--move", "--move"])).toThrow(
      "Unexpected arguments: --move"
    );
    expect(gitIn(repo, "branch", "--show-current")).toBe("main");
  });

  it("requires the Node major from .nvmrc", () => {
    const { repo } = setupRepos();
    writeTextFile(path.join(repo, ".nvmrc"), "v18.20.0\n");
    expect(() => runRelease(repo, ["commit"])).toThrow("does not match .nvmrc (18)");

    writeTextFile(path.join(repo, ".nvmrc"), `v${process.versions.node}\n`);
    expect(() => runRelease(repo, ["commit"])).toThrow("Run prepare first");
  });
});

describe("release commit", () => {
  const committedFiles = (repo: string) =>
    gitIn(repo, "show", "-z", "--name-only", "--no-renames", "--format=", "HEAD")
      .split("\0")
      .filter(Boolean)
      .sort();

  it.each([
    ["staged", (repo: string) => gitIn(repo, "rm", "--quiet", "skills/old.md")],
    ["unstaged", (repo: string) => rmSync(path.join(repo, "skills/old.md"))],
  ])("commits a release file with a %s deletion", (_name, remove) => {
    const { repo } = setupPrepared(["skills/old.md"]);
    remove(repo);

    runRelease(repo, ["commit"]);
    expect(committedFiles(repo)).toEqual([
      "lib/CHANGELOG.md",
      "lib/package.json",
      "skills/old.md",
    ]);
    expect(gitIn(repo, "status", "--porcelain")).toBe("");
  });

  it("commits release files with spaces, quotes and non-ASCII characters", () => {
    const files = [
      "skills/my skill.md",
      "skills/a -> b.md",
      'skills/"q".md',
      "skills/ключ.md",
    ];
    const { repo } = setupPrepared(files);
    for (const file of files) writeTextFile(path.join(repo, file), "edited\n");

    expect(runRelease(repo, ["commit"]).output).toContain("skills/ключ.md");
    expect(committedFiles(repo)).toEqual(
      ["lib/CHANGELOG.md", "lib/package.json", ...files].sort()
    );
  });

  it("accepts a rename inside skills but not one that moves source into it", () => {
    const { repo } = setupPrepared(["skills/old.md", "lib/src/a.ts"]);
    gitIn(repo, "mv", "lib/src/a.ts", "skills/a.ts");

    expect(() => runRelease(repo, ["commit"])).toThrow(
      "Not release files: lib/src/a.ts."
    );
    gitIn(repo, "mv", "skills/a.ts", "lib/src/a.ts");
    gitIn(repo, "mv", "skills/old.md", "skills/new.md");
    runRelease(repo, ["commit"]);
    expect(committedFiles(repo)).toEqual([
      "lib/CHANGELOG.md",
      "lib/package.json",
      "skills/new.md",
      "skills/old.md",
    ]);
  });

  it("commits the current text of a new release file only once it is staged", () => {
    const { repo } = setupPrepared();
    writeTextFile(path.join(repo, "skills/new.md"), "first\n");
    expect(() => runRelease(repo, ["commit"])).toThrow(
      "Not release files: skills/new.md."
    );

    gitIn(repo, "add", "skills/new.md");
    writeTextFile(path.join(repo, "skills/new.md"), "second\n");
    runRelease(repo, ["commit"]);
    expect(gitIn(repo, "show", "HEAD:skills/new.md")).toBe("second");
  });

  it("names every file that is not a release file, staged or not", () => {
    const { repo } = setupPrepared(["lib/src/a.ts"]);
    writeTextFile(path.join(repo, "lib/src/a.ts"), "edited\n");
    writeTextFile(path.join(repo, "package.json"), "{}\n");
    gitIn(repo, "add", "package.json");
    const head = gitIn(repo, "rev-parse", "HEAD");

    expect(() => runRelease(repo, ["commit"])).toThrow(
      "Not release files: lib/src/a.ts, package.json."
    );
    expect(gitIn(repo, "rev-parse", "HEAD")).toBe(head);
  });

  it("does not commit while the version files are out of sync", () => {
    const { repo } = setupPrepared();
    const head = gitIn(repo, "rev-parse", "HEAD");
    const checkVersions = () => {
      throw new Error("lib/jsr.json does not match");
    };

    expect(() => runRelease(repo, ["commit"], { overrides: { checkVersions } })).toThrow(
      "lib/jsr.json does not match"
    );
    expect(gitIn(repo, "rev-parse", "HEAD")).toBe(head);
  });

  it("agrees with the release notes that bare headings are not entries", () => {
    const { repo } = setupPrepared();
    editChangelog(
      repo,
      "## [Unreleased]\n",
      "## [Unreleased]\n### Added\n<!-- next release -->\n"
    );

    expect(runRelease(repo, ["commit"]).output).toContain("(created)");
  });

  it("requires the version section and something to commit", () => {
    const { repo } = setupPrepared();
    const prepared = readText(repo, "lib/CHANGELOG.md");
    editChangelog(repo, "## [2.7.0]", "## [2.7]");
    expect(() => runRelease(repo, ["commit"])).toThrow(
      "lib/CHANGELOG.md has no [2.7.0] section. Run prepare first."
    );

    writeTextFile(path.join(repo, "lib/CHANGELOG.md"), prepared);
    expect(runRelease(repo, ["commit"]).output).toContain("(created)");

    // A branch of a version that is already on main has nothing to release.
    const released = setupRepos("").repo;
    gitIn(released, "switch", "--quiet", "-c", "release-v2.6.1");
    commitFile(released, "lib/src/a.ts", "feat: next");
    expect(() => runRelease(released, ["commit"])).toThrow(
      "Nothing to commit. Run prepare first."
    );
  });

  it("continues after a fix lands on top of the release commit", () => {
    const { repo, remote } = setupPushed();
    runRelease(repo, ["tag"]);
    commitFile(repo, "lib/src/fix.ts", "fix: found in validation");
    expect(() => runRelease(repo, ["pr"])).toThrow("Run commit first");

    const { output } = runRelease(repo, ["commit"]);
    expect(output).toContain("chore: v2.7.0 (created)\nfiles: none");
    expect(committedFiles(repo)).toEqual([]);
    expect(runRelease(repo, ["commit"]).output).toContain("(already committed)");

    // Nothing was rewritten, so the push needs no --force. The old tag still needs --move.
    expect(runRelease(repo, ["pr"]).output).toContain("pushed: origin/release-v2.7.0\n");
    expect(() => runRelease(repo, ["tag"])).toThrow(DecisionNeeded);
    runRelease(repo, ["tag", "--move"]);
    expect(gitIn(remote, "log", "--format=%s", "main..v2.7.0")).toBe(
      "chore: v2.7.0\nfix: found in validation\nchore: v2.7.0"
    );
  });

  it("puts later release edits into the new release commit", () => {
    const { repo } = setupPushed();
    const first = gitIn(repo, "rev-parse", "HEAD");
    commitFile(repo, "lib/src/fix.ts", "fix: found in validation");
    editChangelog(repo, "- new fix", "- new fix\n- late fix");

    expect(runRelease(repo, ["commit"]).output).toContain("(created)");
    expect(committedFiles(repo)).toEqual(["lib/CHANGELOG.md"]);
    expect(gitIn(repo, "rev-parse", "HEAD~2")).toBe(first);

    // Undoing the only edit leaves an empty commit, which git amends only when told to.
    editChangelog(repo, "\n- late fix", "");
    expect(runRelease(repo, ["commit"]).output).toContain("(amended)");
    expect(committedFiles(repo)).toEqual([]);
  });

  it("continues after main is merged into the release branch", () => {
    const { repo, remote } = setupPushed();
    pushFromElsewhere(remote, "main", "lib/src/other.ts");
    expect(() => runRelease(repo, ["prepare", "minor"])).toThrow("merge or rebase");
    gitIn(repo, "merge", "--quiet", "--no-edit", "origin/main");

    runRelease(repo, ["prepare", "minor"]);
    expect(runRelease(repo, ["commit"]).output).toContain("(created)");
    expect(runRelease(repo, ["pr"]).output).toContain("pushed: origin/release-v2.7.0\n");
    expect(runRelease(repo, ["tag"]).output).toContain("(created, on origin)");
  });

  it("continues when the prepared files were committed under another message", () => {
    const { repo } = setupPrepared();
    gitIn(repo, "commit", "--quiet", "--all", "-m", "docs: not a release commit");

    expect(runRelease(repo, ["commit"]).output).toContain("chore: v2.7.0 (created)");
    expect(runRelease(repo, ["pr"]).output).toContain("(created)");
  });

  it("amends only the release commit and keeps the commits below it", () => {
    const { repo } = setupPrepared();
    gitIn(repo, "stash", "--quiet");
    commitFile(repo, "lib/src/fix.ts", "fix: found in validation");
    gitIn(repo, "stash", "pop", "--quiet");

    expect(runRelease(repo, ["commit"]).output).toContain("(created)");
    editChangelog(repo, "- new fix", "- reworded fix");
    expect(runRelease(repo, ["commit"]).output).toContain("(amended)");
    expect(gitIn(repo, "log", "--format=%s", "origin/main..HEAD")).toBe(
      "chore: v2.7.0\nfix: found in validation"
    );
  });

  it("reports a package.json without a version", () => {
    const { repo } = setupPrepared();
    writeJsonFile(path.join(repo, "lib/package.json"), {});

    expect(() => runRelease(repo, ["commit"])).toThrow("lib/package.json has no version");
  });
});

describe("release pr", () => {
  it("requires a clean release commit on top of origin/main", () => {
    const { repo, remote } = setupPrepared();
    expect(() => runRelease(repo, ["pr"])).toThrow(
      "HEAD is not the release commit 'chore: v2.7.0'. Run commit first."
    );

    runRelease(repo, ["commit"]);
    editChangelog(repo, "- new fix", "- reworded fix");
    expect(() => runRelease(repo, ["pr"])).toThrow("uncommitted changes");

    runRelease(repo, ["commit"]);
    pushFromElsewhere(remote, "main", "lib/src/other.ts");
    expect(() => runRelease(repo, ["pr"])).toThrow(
      "release-v2.7.0 does not contain origin/main"
    );
    expect(gitIn(remote, "branch", "--list", "release-*")).toBe("");
  });

  it("does not overwrite a commit that someone else pushed", () => {
    const { repo, remote } = setupPushed();
    const theirs = pushFromElsewhere(remote, "release-v2.7.0", "skills/theirs.md");

    expect(() => runRelease(repo, ["pr"])).toThrow(DecisionNeeded);
    expect(gitIn(remote, "rev-parse", "release-v2.7.0")).toBe(theirs);
  });

  it("does not force a push that is a fast-forward", () => {
    const { repo, remote } = setupPrepared();
    runRelease(repo, ["commit"]);
    gitIn(repo, "push", "--quiet", "origin", "HEAD~1:refs/heads/release-v2.7.0");

    const { output } = runRelease(repo, ["pr", "--force"]);
    expect(output).toContain("pushed: origin/release-v2.7.0\n");
    expect(gitIn(remote, "rev-parse", "release-v2.7.0")).toBe(
      gitIn(repo, "rev-parse", "HEAD")
    );
  });

  it("can be rerun after GitHub fails to create the PR", () => {
    const { repo } = setupPrepared();
    runRelease(repo, ["commit"]);
    const gh = (args: string[]) => {
      if (args[1] === "create") throw new Error("gh pr create failed");
      return "";
    };

    expect(() => runRelease(repo, ["pr"], { overrides: { gh } })).toThrow(
      "gh pr create failed"
    );
    expect(runRelease(repo, ["pr"]).output).toContain(`pr: ${PR_URL} (created)`);
  });

  it("looks only for an open PR from the release branch to main", () => {
    const { repo } = setupPrepared();
    runRelease(repo, ["commit"]);
    const { gh } = runRelease(repo, ["pr"], { openPr: `${PR_URL}\n` });

    expect(gh).toHaveBeenCalledTimes(1);
    const [args] = gh.mock.calls[0];
    expect(args.join(" ")).toContain(
      "pr list --head release-v2.7.0 --base main --state open"
    );
  });
});

describe("release tag", () => {
  const tagOf = (repo: string) => gitIn(repo, "rev-parse", "v2.7.0^{commit}");
  const never = () => {
    throw new Error("npm must not be asked");
  };

  it("requires a clean release commit that is on origin", () => {
    const { repo } = setupPushed();
    editChangelog(repo, "- new fix", "- reworded fix");
    expect(() => runRelease(repo, ["tag"])).toThrow(
      "HEAD must be a clean 'chore: v2.7.0' commit"
    );

    runRelease(repo, ["commit"]);
    expect(() => runRelease(repo, ["tag"])).toThrow(
      "origin/release-v2.7.0 is not at HEAD. Run pr first"
    );
    expect(gitIn(repo, "tag", "--list", "v2.7.0")).toBe("");
  });

  it("pushes a local tag that never reached origin", () => {
    const { repo, remote } = setupPushed();
    gitIn(repo, "tag", "-a", "v2.7.0", "-m", "release v2.7.0");

    expect(
      runRelease(repo, ["tag"], { overrides: { isPublished: never } }).output
    ).toContain("(exists, on origin)");
    expect(tagOf(remote)).toBe(gitIn(repo, "rev-parse", "HEAD"));
  });

  it("accepts a lightweight tag on the release commit", () => {
    const { repo, remote } = setupPushed();
    gitIn(repo, "tag", "v2.7.0");
    gitIn(repo, "push", "--quiet", "origin", "v2.7.0");

    expect(runRelease(repo, ["tag"]).output).toContain("(exists, on origin)");
    expect(tagOf(remote)).toBe(gitIn(repo, "rev-parse", "HEAD"));
  });

  it.each([
    ["only locally", ["tag", "v2.7.0", "HEAD~1"]],
    ["only on origin", ["push", "--quiet", "origin", "HEAD~1:refs/tags/v2.7.0"]],
  ])("asks before it moves a tag that is stale %s", (_name, createStaleTag) => {
    const { repo, remote } = setupPushed();
    gitIn(repo, ...createStaleTag);
    const before = gitIn(remote, "tag", "--list");

    expect(() => runRelease(repo, ["tag"])).toThrow(
      `tag v2.7.0 points to ${gitIn(repo, "rev-parse", "--short=7", "HEAD~1")}, not to HEAD`
    );
    expect(() => runRelease(repo, ["tag", "--move"], { published: true })).toThrow(
      "2.7.0 is already published on npm, so v2.7.0 must stay"
    );
    expect(gitIn(remote, "tag", "--list")).toBe(before);

    expect(runRelease(repo, ["tag", "--move"]).output).toContain("(moved, on origin)");
    expect(tagOf(repo)).toBe(gitIn(repo, "rev-parse", "HEAD"));
    expect(tagOf(remote)).toBe(gitIn(repo, "rev-parse", "HEAD"));
    expect(gitIn(remote, "tag", "--list")).toBe("v2.6.1\nv2.7.0");
  });

  it("does not ask npm when --move has nothing to move", () => {
    const { repo } = setupPushed();

    expect(
      runRelease(repo, ["tag", "--move"], { overrides: { isPublished: never } }).output
    ).toContain("(created, on origin)");
  });
});

describe("release check", () => {
  const NPM_LOG = 'echo "$*" >> npm.log';
  const readCommands = (repo: string) => readText(repo, "npm.log").trim().split("\n");

  it("runs only npm scripts that exist, and skill recipes only for changed skills", () => {
    const { repo } = setupRepos();
    commitFile(repo, "skills/demo.md", "docs: skill");
    gitIn(repo, "push", "--quiet", "origin", "main");
    const { output } = withCommands({ npm: NPM_LOG }, () => runRelease(repo, ["check"]));
    const commands = readCommands(repo);

    expect(output.split("\n")).toHaveLength(commands.length);
    expect(output).toMatch(/^(ok {3}.+ \(\d+s\)\n?)+$/);
    expect(output).not.toContain("skill recipes");
    for (const command of commands) {
      const [, script] = command.split(" ");
      const workspace = command.match(/-w (\S+)/)?.[1] ?? "";
      const { scripts } = JSON.parse(
        readText(path.join(repoRoot, workspace), "package.json")
      ) as { scripts: Record<string, string> };

      expect(scripts).toHaveProperty([script]);
    }

    rmSync(path.join(repo, "npm.log"));
    writeTextFile(path.join(repo, "skills/demo.md"), "edited\n");
    expect(
      withCommands({ npm: NPM_LOG }, () => runRelease(repo, ["check"])).output
    ).toContain("ok   skill recipes");
    expect(readCommands(repo)).toEqual([...commands, "run check:skill-recipes"]);
  });

  it("runs every check, shows the end of the failed output and then fails", () => {
    const { repo } = setupRepos();
    const lines: string[] = [];
    const npm = `${NPM_LOG}
case "$*" in
  "run lint") i=1; while [ $i -le 40 ]; do echo "line $i"; i=$((i + 1)); done; echo "bad" >&2; exit 1;;
  "run knip") exit 3;;
esac`;

    expect(() =>
      withCommands({ npm }, () =>
        runRelease(repo, ["check"], { overrides: { log: line => lines.push(line) } })
      )
    ).toThrow("Failed checks: lint, knip");
    const failure = lines.find(line => line.startsWith("FAIL lint")) ?? "";

    expect(failure).toContain("npm run lint\n");
    expect(failure.split("\n").at(-1)).toBe("bad");
    expect(failure).toContain("\nline 40\n");
    expect(failure.split("\n")).toHaveLength(31);
    expect(lines).toHaveLength(readCommands(repo).length);
  });
});

describe("release context", () => {
  const contextFor = (name = "some-package") => {
    const repo = createTempDir();
    writeJsonFile(path.join(repo, "lib/package.json"), { name, version: "2.7.0" });
    return { repo, ctx: createContext({ repo }) };
  };

  it.each([
    ["a published version", "echo 2.7.0", true],
    ["a version npm does not list", "exit 0", false],
    ["an unknown package", 'echo "npm error code E404" >&2; exit 1', false],
  ])("asks npm about %s", (_name, script, expected) => {
    const { repo, ctx } = contextFor();
    const npm = `echo "$*" > npm.log\n${script}`;

    expect(withCommands({ npm }, () => ctx.isPublished("2.7.0"))).toBe(expected);
    expect(readText(repo, "npm.log")).toBe("view some-package@2.7.0 version\n");
  });

  it("does not take an npm failure for an unpublished version", () => {
    const { ctx } = contextFor();
    const npm = 'echo "npm error code ENOTFOUND" >&2; exit 1';

    expect(() => withCommands({ npm }, () => ctx.isPublished("2.7.0"))).toThrow(
      "npm view some-package@2.7.0 failed:\nnpm error code ENOTFOUND"
    );
  });

  it("bumps through npm run version and passes the PR body to gh on stdin", () => {
    const { repo, ctx } = contextFor();
    const npm = 'echo "$*" > npm.log';

    withCommands({ npm }, () => ctx.bumpVersionFiles("minor"));
    expect(readText(repo, "npm.log")).toBe("run version -- minor\n");
    expect(withCommands({ gh: "cat" }, () => ctx.gh(["pr"], "the body\n"))).toBe(
      "the body"
    );
    expect(() => withCommands({ gh: "echo oops; exit 1" }, () => ctx.gh(["pr"]))).toThrow(
      "gh pr failed:\noops"
    );
  });

  it("checks the version files of the given repo", () => {
    expect(() => contextFor().ctx.checkVersions()).toThrow("lib/jsr.json");
    expect(() => createContext({ repo: repoRoot }).checkVersions()).not.toThrow();
  });

  it("dates the release in local time", () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    vi.useFakeTimers({ now: new Date("2026-01-06T07:30:00Z") });

    try {
      expect(createContext().today).toBe("2026-01-05");
    } finally {
      vi.useRealTimers();
      vi.stubEnv("TZ", undefined);
    }
  });
});

describe("release process", () => {
  const execute = (repo: string, ...args: string[]) =>
    spawnSync(
      "node",
      [
        fileURLToPath(new URL("../release.mts", import.meta.url)),
        ...args,
        "--repo",
        repo,
      ],
      { encoding: "utf8" }
    );

  it("exits with 2 and prints the options when the user has to decide", () => {
    const { repo } = setupRepos();
    gitIn(repo, "switch", "--quiet", "-c", "feature");
    const result = execute(repo, "prepare", "minor");

    expect(result).toMatchObject({ status: 2, stderr: "" });
    expect(result.stdout).toContain("release: v2.7.0 (minor from 2.6.1)\ndecision: ");
    expect(result.stdout).toContain("--branch rename");
  });

  it("exits with 1 and prints how to fix an error", () => {
    const { repo } = setupRepos();

    expect(execute(repo, "commit")).toMatchObject({
      status: 1,
      stdout: "",
      stderr:
        "lib/package.json is 2.6.1, so expected branch release-v2.6.1, but on 'main'. Run prepare first.\n",
    });
  });

  it("does nothing when it is only imported", () => {
    const { repo } = setupRepos();
    const script = path.join(repo, "import.mts");
    writeTextFile(
      script,
      `await import(${JSON.stringify(new URL("../release.mts", import.meta.url).href)});\n`
    );

    expect(spawnSync("node", [script], { encoding: "utf8" })).toMatchObject({
      status: 0,
      stdout: "",
      stderr: "",
    });
  });
});

describe("release commit, pr and tag", () => {
  it("commits, opens the PR, tags the branch commit, amends and moves the tag", () => {
    const { repo, remote } = setupRepos();
    const remoteTag = () => gitIn(remote, "rev-parse", "v2.7.0^{commit}");
    runRelease(repo, ["prepare", "minor"]);

    writeTextFile(path.join(repo, "lib/src/other.ts"), "export {};\n");
    expect(() => runRelease(repo, ["commit"])).toThrow(
      "Not release files: lib/src/other.ts"
    );
    gitIn(repo, "clean", "--quiet", "-f", "lib/src");

    expect(runRelease(repo, ["commit"]).output).toContain("chore: v2.7.0 (created)");
    expect(runRelease(repo, ["commit"]).output).toContain("(already committed)");
    expect(() => runRelease(repo, ["tag"])).toThrow("Run pr first");

    const first = runRelease(repo, ["pr"]);
    expect(first.output).toContain("pushed: origin/release-v2.7.0");
    expect(first.output).toContain("pr: https://example.test/pull/1 (created)");
    expect(first.gh).toHaveBeenCalledWith(
      expect.arrayContaining(["create", "--title", "chore: v2.7.0"]),
      buildPrBody("2.7.0")
    );

    const firstCommit = gitIn(repo, "rev-parse", "HEAD");
    expect(runRelease(repo, ["tag"]).output).toContain("(created, on origin)");
    expect(gitIn(repo, "cat-file", "-t", "v2.7.0")).toBe("tag");
    expect(remoteTag()).toBe(firstCommit);
    expect(runRelease(repo, ["tag"]).output).toContain("(exists, on origin)");

    writeTextFile(
      path.join(repo, "lib/CHANGELOG.md"),
      readText(repo, "lib/CHANGELOG.md").replace("- new fix", "- reworded fix")
    );
    expect(runRelease(repo, ["commit"]).output).toContain("chore: v2.7.0 (amended)");
    expect(gitIn(repo, "rev-list", "--count", "origin/main..HEAD")).toBe("1");
    expect(() => runRelease(repo, ["pr"])).toThrow(DecisionNeeded);
    const forced = runRelease(repo, ["pr", "--force"], { openPr: PR_URL });
    expect(forced.output).toContain("(force-with-lease)");
    expect(forced.output).toContain(`pr: ${PR_URL} (exists)`);
    expect(forced.gh).not.toHaveBeenCalledWith(
      expect.arrayContaining(["edit"]),
      expect.anything()
    );
    expect(forced.gh).not.toHaveBeenCalledWith(
      expect.arrayContaining(["create"]),
      expect.anything()
    );

    const amended = gitIn(repo, "rev-parse", "HEAD");
    expect(() => runRelease(repo, ["tag"])).toThrow(DecisionNeeded);
    expect(() => runRelease(repo, ["tag", "--move"], { published: true })).toThrow(
      "already published on npm"
    );
    expect(remoteTag()).toBe(firstCommit);

    expect(runRelease(repo, ["tag", "--move"]).output).toContain("(moved, on origin)");
    expect(gitIn(repo, "rev-parse", "v2.7.0^{commit}")).toBe(amended);
    expect(remoteTag()).toBe(amended);
  });

  it("fetches a tag that only exists on origin", () => {
    const { repo, remote } = setupRepos();
    runRelease(repo, ["prepare", "patch"]);
    runRelease(repo, ["commit"]);
    runRelease(repo, ["pr"]);
    runRelease(repo, ["tag"]);
    gitIn(repo, "tag", "-d", "v2.6.2");

    expect(runRelease(repo, ["tag"]).output).toContain("(exists, on origin)");
    expect(gitIn(repo, "rev-parse", "v2.6.2")).toBe(gitIn(remote, "rev-parse", "v2.6.2"));
  });

  it("requires the release branch for commit, pr and tag", () => {
    const { repo } = setupRepos();

    expect(() => runRelease(repo, ["commit"])).toThrow("expected branch release-v2.6.1");
    expect(() => runRelease(repo, ["pr"])).toThrow("Run prepare first");
    expect(() => runRelease(repo, ["tag"])).toThrow("Run prepare first");
  });
});
