#!/usr/bin/env node
/**
 * Builds GitHub release notes from `lib/CHANGELOG.md`, the single source of release notes.
 *
 * Usage: node scripts/release-notes.mts <command> [--repo <path>] [--tag <vX.Y.Z>]
 *   render [--out <file>]
 *       Print (or write) the GitHub release body: the `[X.Y.Z]` section without its heading,
 *       followed by a compare link from the previous changelog version.
 *   preview --out <file>
 *       Write the release PR comment: a short header and the exact release body, or the
 *       validation error. It still exits 1 on an invalid changelog so the job fails.
 *   check [--base <git-ref>]
 *       Validate only. With `--base`, skip when `lib/package.json` has the same version at
 *       that ref, so only PRs that bump the version need a valid changelog section.
 *
 * Inputs: `lib/package.json` (version, repository URL) and `lib/CHANGELOG.md`. `--tag` is the
 * release tag and must be `v` plus the package version; without it the package version is used.
 * Validation: the version section exists and has entries, `[Unreleased]` is empty, and links
 * are absolute, because relative links break on the GitHub release page.
 * Outputs: text on stdout or in `--out`; errors on stderr with exit code 1.
 * Details: only Node built-ins are used, so workflows run it right after `setup-node`, without
 * installing dependencies. The previous version comes from the changelog, not from git tags.
 */

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { getErrorMessage, isMainModule } from "./common.mts";
import { readChangelogSection } from "./release.mts";

const CHANGELOG = "lib/CHANGELOG.md";
const PACKAGE_JSON = "lib/package.json";

const USAGE = `Usage: node scripts/release-notes.mts <command> [--repo <path>] [--tag <vX.Y.Z>]
  render [--out <file>]
  preview --out <file>
  check [--base <git-ref>]`;

type PackageJson = {
  version?: unknown;
  repository?: string | { url?: string };
};

/** Returns the section body without its `## [version]` heading. */
const sectionBody = (section: string) => section.replace(/^## .*\n?/, "").trim();

/** `git+https://github.com/owner/repo.git` -> `https://github.com/owner/repo`. */
export const toRepoUrl = (repository: PackageJson["repository"]) => {
  const url = typeof repository === "string" ? repository : repository?.url;
  const match = url?.match(
    /^(?:git\+)?(https:\/\/github\.com\/[^/]+\/[^/]+?)(?:\.git)?\/?$/
  );

  if (!match) {
    throw new Error(`${PACKAGE_JSON} needs a https://github.com repository URL.`);
  }

  return match[1];
};

/** Returns the version of the changelog section that follows `version`, if any. */
export const previousVersion = (changelog: string, version: string) => {
  const versions = [...changelog.matchAll(/^## \[([^\]]+)\]/gm)].map(match => match[1]);
  const index = versions.indexOf(version);

  return index === -1 ? undefined : versions[index + 1];
};

/** Returns link and image targets that are not absolute URLs. */
export const findRelativeLinks = (markdown: string) =>
  [...markdown.matchAll(/\]\(\s*<?([^)\s>]+)/g)]
    .map(match => match[1])
    .filter(target => !/^(https?:\/\/|mailto:)/i.test(target));

/** Validates the changelog for `version` and returns the GitHub release body. */
export const renderReleaseNotes = (
  changelog: string,
  version: string,
  repoUrl: string
) => {
  const section = readChangelogSection(changelog, version);

  if (!section) {
    throw new Error(`${CHANGELOG} has no "## [${version}]" section.`);
  }

  const body = sectionBody(section);

  if (!body) {
    throw new Error(`The [${version}] section of ${CHANGELOG} has no entries.`);
  }
  if (sectionBody(readChangelogSection(changelog, "Unreleased") ?? "")) {
    throw new Error(
      `[Unreleased] in ${CHANGELOG} still has entries. Move them into [${version}].`
    );
  }

  const relative = findRelativeLinks(body);

  if (relative.length) {
    throw new Error(
      `Relative links break on the GitHub release page. Use absolute URLs in [${version}] of ${CHANGELOG}: ${relative.join(", ")}`
    );
  }

  const previous = previousVersion(changelog, version);
  const compare = previous
    ? `\n\n**Full Changelog**: ${repoUrl}/compare/v${previous}...v${version}`
    : "";

  return `${body}${compare}\n`;
};

export const buildPreview = (version: string, notes: string) =>
  [
    "## Release notes preview",
    "",
    `The GitHub release \`v${version}\` will be published with the text below, taken from the \`[${version}]\` section of \`${CHANGELOG}\`.`,
    "",
    "---",
    "",
    notes,
  ].join("\n");

export const buildPreviewError = (message: string) =>
  [
    "## Release notes preview",
    "",
    `Cannot build the release notes from \`${CHANGELOG}\`:`,
    "",
    message,
    "",
    "Fix the changelog and push again.",
    "",
  ].join("\n");

const readPackageJson = (repo: string) =>
  JSON.parse(readFileSync(path.join(repo, PACKAGE_JSON), "utf8")) as PackageJson;

const readVersion = (packageJson: PackageJson) => {
  if (typeof packageJson.version !== "string") {
    throw new Error(`${PACKAGE_JSON} has no version.`);
  }

  return packageJson.version;
};

const versionAt = (repo: string, ref: string) => {
  const result = spawnSync("git", ["show", `${ref}:${PACKAGE_JSON}`], {
    cwd: repo,
    encoding: "utf8",
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Cannot read ${PACKAGE_JSON} at ${ref}:\n${result.stderr.trim()}`);
  }

  return readVersion(JSON.parse(result.stdout) as PackageJson);
};

/** Reads the package version and checks it against the release tag, when one is given. */
const resolveRelease = (repo: string, tag?: string) => {
  const packageJson = readPackageJson(repo);
  const version = readVersion(packageJson);

  if (tag !== undefined && tag !== `v${version}`) {
    throw new Error(`Tag ${tag} does not match ${PACKAGE_JSON} version ${version}.`);
  }

  return { version, repoUrl: toRepoUrl(packageJson.repository) };
};

const readChangelog = (repo: string) => readFileSync(path.join(repo, CHANGELOG), "utf8");

export const main = (
  argv: string[],
  log: (line: string) => void = line => process.stdout.write(`${line}\n`)
) => {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      repo: { type: "string", default: "." },
      tag: { type: "string" },
      out: { type: "string" },
      base: { type: "string" },
    },
  });
  const [command, ...extra] = positionals;
  const repo = path.resolve(values.repo);

  if (extra.length) {
    throw new Error(`Unexpected arguments: ${extra.join(" ")}\n${USAGE}`);
  }

  if (command === "render") {
    const { version, repoUrl } = resolveRelease(repo, values.tag);
    const notes = renderReleaseNotes(readChangelog(repo), version, repoUrl);

    if (values.out) {
      writeFileSync(values.out, notes);
      log(`release notes: v${version} -> ${values.out}`);
    } else {
      log(notes.trimEnd());
    }
    return;
  }

  if (command === "preview") {
    if (!values.out) {
      throw new Error(`preview needs --out <file>.\n${USAGE}`);
    }

    try {
      const { version, repoUrl } = resolveRelease(repo, values.tag);
      writeFileSync(
        values.out,
        buildPreview(version, renderReleaseNotes(readChangelog(repo), version, repoUrl))
      );
      log(`release notes preview: v${version} -> ${values.out}`);
    } catch (error) {
      writeFileSync(values.out, buildPreviewError(getErrorMessage(error)));
      throw error;
    }
    return;
  }

  if (command === "check") {
    const { version, repoUrl } = resolveRelease(repo, values.tag);

    if (values.base && versionAt(repo, values.base) === version) {
      log(
        `release notes: ${PACKAGE_JSON} is still ${version} at ${values.base}, skipped`
      );
      return;
    }

    renderReleaseNotes(readChangelog(repo), version, repoUrl);
    log(`release notes: [${version}] section of ${CHANGELOG} is valid`);
    return;
  }

  throw new Error(USAGE);
};

if (isMainModule(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${getErrorMessage(error)}\n`);
    process.exit(1);
  }
}
