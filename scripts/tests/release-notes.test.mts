import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  findRelativeLinks,
  main,
  previousVersion,
  renderReleaseNotes,
  toRepoUrl,
} from "../release-notes.mts";
import { createTempDir, writeJsonFile, writeTextFile } from "./test-helpers.mts";

const REPO_URL = "https://github.com/owner/repo";

const changelog = ({ unreleased = "", current = "### Fixed\n- new fix\n" } = {}) =>
  `# Changelog\n\n## [Unreleased]\n${unreleased}\n## [2.7.0] - 2026-11-09\n${current}\n## [2.6.1] - 2026-10-31\n### Fixed\n- old fix\n`;

const writePackage = (repo: string, version: string) =>
  writeJsonFile(path.join(repo, "lib/package.json"), {
    version,
    repository: { type: "git", url: `git+${REPO_URL}.git`, directory: "lib" },
  });

const writeChangelog = (repo: string, text: string) =>
  writeTextFile(path.join(repo, "lib/CHANGELOG.md"), text);

const setupRepo = (version = "2.7.0", changelogText = changelog()) => {
  const repo = createTempDir();

  writePackage(repo, version);
  writeChangelog(repo, changelogText);

  return repo;
};

const git = (repo: string, ...args: string[]) => execFileSync("git", args, { cwd: repo });

const commitAll = (repo: string, message: string) => {
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "-m", message);
};

const run = (repo: string, args: string[]) => {
  const lines: string[] = [];
  main([...args, "--repo", repo], line => lines.push(line));
  return lines.join("\n");
};

beforeAll(() => {
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  vi.stubEnv("GIT_AUTHOR_NAME", "Release Notes Test");
  vi.stubEnv("GIT_AUTHOR_EMAIL", "release-notes@example.test");
  vi.stubEnv("GIT_COMMITTER_NAME", "Release Notes Test");
  vi.stubEnv("GIT_COMMITTER_EMAIL", "release-notes@example.test");
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("release-notes helpers", () => {
  it("normalizes the package repository URL", () => {
    expect(toRepoUrl({ url: `git+${REPO_URL}.git` })).toBe(REPO_URL);
    expect(toRepoUrl(REPO_URL)).toBe(REPO_URL);
    expect(() => toRepoUrl({ url: "git@github.com:owner/repo.git" })).toThrow(
      "https://github.com repository URL"
    );
    expect(() => toRepoUrl(undefined)).toThrow("https://github.com repository URL");
  });

  it("finds the previous changelog version", () => {
    expect(previousVersion(changelog(), "2.7.0")).toBe("2.6.1");
    expect(previousVersion(changelog(), "2.6.1")).toBeUndefined();
    expect(previousVersion(changelog(), "9.9.9")).toBeUndefined();
  });

  it("reports only links that are not absolute URLs", () => {
    expect(
      findRelativeLinks(
        "[api](https://example.com/a) [cdn](//cdn.example.com/a) [mail](mailto:a@b.c) [doc](./doc.md) ![img](<img.png>) [top](#top)"
      )
    ).toEqual(["./doc.md", "img.png", "#top"]);
  });

  it("checks reference definitions and HTML links but not code", () => {
    expect(
      findRelativeLinks(
        "- see [guide][g], <a href=\"./a.md\">a</a> and <img src='b.png'>[^1]\n\n[g]: ./MIGRATION.md\n[abs]: https://example.com\n[^1]: a note"
      )
    ).toEqual(["./MIGRATION.md", "./a.md", "b.png"]);
    expect(
      findRelativeLinks(
        '- fix `items[0](x)` calls\n\n```tsx\n<a href="./x">[a](b)</a>\n```'
      )
    ).toEqual([]);
  });

  it("skips tilde fences, long fences and code spans with inner backticks", () => {
    expect(
      findRelativeLinks(
        "~~~md\n[a](./a)\n```\n[b](./b)\n~~~\n````\n```\n<img src=c.png>\n````\n- `` x ` [d](./d) ``"
      )
    ).toEqual([]);
    expect(findRelativeLinks("```\n[a](./a)")).toEqual([]);
  });

  it("checks links that only look like they are in code", () => {
    expect(findRelativeLinks("- \\`[a](./a)\\` and \\\\`code`")).toEqual(["./a"]);
    expect(findRelativeLinks("- `` lone run [b](./b) `")).toEqual(["./b"]);
    expect(findRelativeLinks("- `open\n- [c](./c) and `closed`")).toEqual(["./c"]);
    expect(findRelativeLinks("- item\n\n      [d](./d)")).toEqual(["./d"]);
  });
});

describe("renderReleaseNotes", () => {
  it("renders the section body with a compare link to the previous version", () => {
    expect(renderReleaseNotes(changelog(), "2.7.0", REPO_URL)).toBe(
      `### Fixed\n- new fix\n\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0\n`
    );
  });

  it("omits the compare link for the first release", () => {
    expect(renderReleaseNotes(changelog(), "2.6.1", REPO_URL)).toBe(
      "### Fixed\n- old fix\n"
    );
  });

  it("rejects a missing or empty section", () => {
    expect(() => renderReleaseNotes(changelog(), "2.8.0", REPO_URL)).toThrow(
      'has no "## [2.8.0]" section'
    );
    expect(() =>
      renderReleaseNotes(changelog({ current: "\n" }), "2.7.0", REPO_URL)
    ).toThrow("[2.7.0] section of lib/CHANGELOG.md has no entries");
    expect(() =>
      renderReleaseNotes(
        changelog({ current: "### Fixed\n\n### Added\n" }),
        "2.7.0",
        REPO_URL
      )
    ).toThrow("[2.7.0] section of lib/CHANGELOG.md has no entries");
  });

  it("rejects unreleased entries but not bare headings", () => {
    expect(() =>
      renderReleaseNotes(
        changelog({ unreleased: "### Fixed\n- late fix\n" }),
        "2.7.0",
        REPO_URL
      )
    ).toThrow("[Unreleased] in lib/CHANGELOG.md still has entries");
    expect(
      renderReleaseNotes(changelog({ unreleased: "### Fixed\n" }), "2.7.0", REPO_URL)
    ).toContain("- new fix");
  });

  it("rejects relative links", () => {
    expect(() =>
      renderReleaseNotes(
        changelog({ current: "### Added\n- see [guide](../MIGRATION.md)\n" }),
        "2.7.0",
        REPO_URL
      )
    ).toThrow(
      "Use absolute URLs in [2.7.0] of lib/CHANGELOG.md, or put examples in fenced code: ../MIGRATION.md"
    );
  });

  it("appends the definitions the section references from elsewhere", () => {
    const withFooter = (current: string, footer: string) =>
      `${changelog({ current })}\n${footer}\n`;
    const notes = renderReleaseNotes(
      withFooter(
        "### Added\n- see [guide][G] and [Docs]\n- `[code]` and [own]\n\n[own]: https://example.com/own\n",
        "[g]: https://example.com/guide\n[docs]: https://example.com/docs\n[code]: ./code.md\n[own]: https://example.com/other\n[unused]: ./unused.md"
      ),
      "2.7.0",
      REPO_URL
    );

    expect(notes).toBe(
      `### Added\n- see [guide][G] and [Docs]\n- \`[code]\` and [own]\n\n[own]: https://example.com/own\n\n[g]: https://example.com/guide\n[docs]: https://example.com/docs\n\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0\n`
    );
    expect(() =>
      renderReleaseNotes(
        withFooter("### Added\n- see [guide][g]\n", "[g]: ./guide.md"),
        "2.7.0",
        REPO_URL
      )
    ).toThrow("or put examples in fenced code: ./guide.md");
  });
});

describe("release-notes CLI", () => {
  it("prints or writes the release body", () => {
    const repo = setupRepo();
    const out = path.join(repo, "notes.md");

    expect(run(repo, ["render"])).toBe(
      `### Fixed\n- new fix\n\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0`
    );
    expect(run(repo, ["render", "--tag", "v2.7.0", "--out", out])).toBe(
      `release notes: v2.7.0 -> ${out}`
    );
    expect(readFileSync(out, "utf8")).toBe(
      renderReleaseNotes(changelog(), "2.7.0", REPO_URL)
    );
  });

  it("rejects a tag that does not match the package version", () => {
    const repo = setupRepo();

    expect(() => run(repo, ["render", "--tag", "v2.7.1"])).toThrow(
      "Tag v2.7.1 does not match lib/package.json version 2.7.0"
    );
    expect(() => run(repo, ["check", "--tag", "2.7.0"])).toThrow(
      "Tag 2.7.0 does not match"
    );
  });

  it("writes the exact release body into the preview", () => {
    const repo = setupRepo();
    const out = path.join(repo, "preview.md");

    expect(run(repo, ["preview", "--out", out])).toBe(
      `release notes preview: v2.7.0 -> ${out}`
    );
    const preview = readFileSync(out, "utf8");
    expect(preview).toContain("The GitHub release `v2.7.0` will be published");
    expect(
      preview.endsWith(`---\n\n${renderReleaseNotes(changelog(), "2.7.0", REPO_URL)}`)
    ).toBe(true);
  });

  it("writes the validation error into the preview and still fails", () => {
    const repo = setupRepo("2.8.0");
    const out = path.join(repo, "preview.md");

    expect(() => run(repo, ["preview", "--out", out])).toThrow('no "## [2.8.0]" section');
    expect(readFileSync(out, "utf8")).toContain(
      'lib/CHANGELOG.md has no "## [2.8.0]" section.\n\nFix the changelog and push again.'
    );
    expect(() => run(repo, ["preview"])).toThrow("preview needs --out <file>");
  });

  it("previews only release-vX.Y.Z branches that match the package version", () => {
    const repo = setupRepo();
    const out = path.join(repo, "preview.md");

    for (const branch of ["release-manager-fixes", "release-v2.7.0-docs", "release"]) {
      expect(run(repo, ["preview", "--branch", branch, "--out", out])).toBe(
        `release notes preview: ${branch} is not a release-vX.Y.Z branch, skipped`
      );
    }
    expect(existsSync(out)).toBe(false);

    expect(run(repo, ["preview", "--branch", "release-v2.7.0", "--out", out])).toBe(
      `release notes preview: v2.7.0 -> ${out}`
    );
    expect(() =>
      run(repo, ["preview", "--branch", "release-v2.7.1", "--out", out])
    ).toThrow("Branch release-v2.7.1 does not match lib/package.json version 2.7.0");
    expect(readFileSync(out, "utf8")).toContain("Branch release-v2.7.1 does not match");
  });

  it("validates only version bumps when a base ref is given", () => {
    const repo = setupRepo(
      "2.6.1",
      changelog({ unreleased: "### Fixed\n- pending fix\n" })
    );

    git(repo, "init", "--quiet", "-b", "main");
    commitAll(repo, "init");

    expect(run(repo, ["check", "--base", "HEAD"])).toBe(
      "release notes: lib/package.json is still 2.6.1 at the merge base with HEAD, skipped"
    );
    expect(() => run(repo, ["check"])).toThrow(
      "[Unreleased] in lib/CHANGELOG.md still has entries"
    );

    writePackage(repo, "2.7.0");
    expect(() => run(repo, ["check", "--base", "HEAD"])).toThrow("still has entries");

    writeChangelog(repo, changelog());
    expect(run(repo, ["check", "--base", "HEAD"])).toBe(
      "release notes: [2.7.0] section of lib/CHANGELOG.md is valid"
    );
    expect(() => run(repo, ["check", "--base", "missing-ref"])).toThrow(
      "git merge-base missing-ref HEAD failed"
    );
  });

  it("skips a branch cut before the base released a new version", () => {
    const repo = setupRepo("2.6.1", changelog());

    git(repo, "init", "--quiet", "-b", "main");
    commitAll(repo, "init");
    git(repo, "checkout", "--quiet", "-b", "feature");
    writeChangelog(repo, changelog({ unreleased: "### Fixed\n- feature fix\n" }));
    commitAll(repo, "fix: feature");
    git(repo, "checkout", "--quiet", "main");
    writePackage(repo, "2.7.0");
    commitAll(repo, "chore: v2.7.0");
    git(repo, "checkout", "--quiet", "feature");

    expect(run(repo, ["check", "--base", "main"])).toBe(
      "release notes: lib/package.json is still 2.6.1 at the merge base with main, skipped"
    );
  });

  it("rejects unknown commands and extra arguments", () => {
    const repo = setupRepo();

    expect(() => run(repo, [])).toThrow("Usage: node scripts/release-notes.mts");
    expect(() => run(repo, ["render", "extra"])).toThrow("Unexpected arguments: extra");
  });
});
