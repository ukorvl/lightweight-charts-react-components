import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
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

const setupRepo = (version = "2.7.0", changelogText = changelog()) => {
  const repo = createTempDir();

  writeJsonFile(path.join(repo, "lib/package.json"), {
    version,
    repository: { type: "git", url: `git+${REPO_URL}.git`, directory: "lib" },
  });
  writeTextFile(path.join(repo, "lib/CHANGELOG.md"), changelogText);

  return repo;
};

const run = (repo: string, args: string[]) => {
  const lines: string[] = [];
  main([...args, "--repo", repo], line => lines.push(line));
  return lines.join("\n");
};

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
        "[api](https://example.com/a) [mail](mailto:a@b.c) [doc](./doc.md) ![img](<img.png>) [top](#top)"
      )
    ).toEqual(["./doc.md", "img.png", "#top"]);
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
  });

  it("rejects unreleased entries", () => {
    expect(() =>
      renderReleaseNotes(
        changelog({ unreleased: "### Fixed\n- late fix\n" }),
        "2.7.0",
        REPO_URL
      )
    ).toThrow("[Unreleased] in lib/CHANGELOG.md still has entries");
  });

  it("rejects relative links", () => {
    expect(() =>
      renderReleaseNotes(
        changelog({ current: "### Added\n- see [guide](../MIGRATION.md)\n" }),
        "2.7.0",
        REPO_URL
      )
    ).toThrow("Use absolute URLs in [2.7.0] of lib/CHANGELOG.md: ../MIGRATION.md");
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

  it("validates only version bumps when a base ref is given", () => {
    const repo = setupRepo(
      "2.6.1",
      changelog({ unreleased: "### Fixed\n- pending fix\n" })
    );
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });

    git("init", "--quiet", "-b", "main");
    git("add", ".");
    git(
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.test",
      "commit",
      "--quiet",
      "-m",
      "init"
    );

    expect(run(repo, ["check", "--base", "HEAD"])).toBe(
      "release notes: lib/package.json is still 2.6.1 at HEAD, skipped"
    );
    expect(() => run(repo, ["check"])).toThrow(
      "[Unreleased] in lib/CHANGELOG.md still has entries"
    );

    writeJsonFile(path.join(repo, "lib/package.json"), {
      version: "2.7.0",
      repository: `${REPO_URL}.git`,
    });
    expect(() => run(repo, ["check", "--base", "HEAD"])).toThrow("still has entries");

    writeTextFile(path.join(repo, "lib/CHANGELOG.md"), changelog());
    expect(run(repo, ["check", "--base", "HEAD"])).toBe(
      "release notes: [2.7.0] section of lib/CHANGELOG.md is valid"
    );
    expect(() => run(repo, ["check", "--base", "missing-ref"])).toThrow(
      "Cannot read lib/package.json at missing-ref"
    );
  });

  it("rejects unknown commands and extra arguments", () => {
    const repo = setupRepo();

    expect(() => run(repo, [])).toThrow("Usage: node scripts/release-notes.mts");
    expect(() => run(repo, ["render", "extra"])).toThrow("Unexpected arguments: extra");
  });
});
