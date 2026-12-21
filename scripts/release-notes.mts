#!/usr/bin/env node
/**
 * Builds GitHub release notes from `lib/CHANGELOG.md`, the single source of release notes.
 *
 * Usage: node scripts/release-notes.mts <command> [--repo <path>] [--tag <vX.Y.Z>]
 *   render [--out <file>]
 *       Print (or write) the GitHub release body: the `[X.Y.Z]` section without its heading,
 *       followed by a compare link from the previous changelog version.
 *   preview --out <file> [--branch <name>]
 *       Write the release PR comment: a short header and the exact release body, or the
 *       validation error. It still exits 1 on an invalid changelog so the job fails. With
 *       `--branch`, a branch that is not `release-vX.Y.Z` is skipped without writing `--out`,
 *       and X.Y.Z must be the package version.
 *   check [--base <git-ref>]
 *       Validate only. With `--base`, skip when `lib/package.json` has the same version at the
 *       merge base of that ref and HEAD, so only PRs that bump the version need a valid
 *       changelog section, also when the base has released since the branch was cut.
 *
 * Inputs: `lib/package.json` (version, repository URL) and `lib/CHANGELOG.md`. `--tag` is the
 * release tag and must be `v` plus the package version; without it the package version is used.
 * Validation: the version section has entries, `[Unreleased]` has none (headings alone do not
 * count), and link targets in inline links, reference definitions and HTML `href`/`src` are
 * absolute, because relative links break on the GitHub release page. Fenced and inline code is
 * not scanned; indented code is, since in a list-heavy changelog that indent is list content.
 * Reference definitions the section uses but that live elsewhere in the changelog (a footer)
 * are appended to the body, so its reference links resolve on the release page too.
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
  preview --out <file> [--branch <name>]
  check [--base <git-ref>]`;

/** The branch `scripts/release.mts` releases from; captures the version. */
const RELEASE_BRANCH = /^release-v(\d+\.\d+\.\d+)$/;

/** Link targets: inline links and images, reference definitions, HTML `href`/`src`. */
const LINK_TARGETS = [
  /\]\(\s*<?([^)\s>]+)/g,
  /^ {0,3}\[(?!\^)[^\]]+\]:\s*<?([^\s>]+)/gm,
  /\b(?:href|src)\s*=\s*["']?([^"'\s>]+)/gi,
];

/** A reference definition line (not a footnote); captures the label. */
const DEFINITION = /^ {0,3}\[(?!\^)([^\]]+)\]:/;

/**
 * Inline tokens to blank out, in CommonMark precedence: a backslash escape, a code span
 * (closed by a backtick run of the same length on the same line), or an unmatched backtick
 * run, which stays literal and so cannot pair with a later run.
 */
const INLINE_CODE = /(\\[!-/:-@[-`{-~])|(`+)(?!`)[^\n]*?(?<!`)\2(?!`)|`+/g;

type PackageJson = {
  version?: unknown;
  repository?: string | { url?: string };
};

/** Returns the section body without its `## [version]` heading. */
const sectionBody = (section: string) => section.replace(/^## .*\n?/, "").trim();

/** True when the text has a line that is neither blank nor a heading. */
const hasEntries = (text: string) =>
  text.split("\n").some(line => line.trim() && !/^#+\s/.test(line.trim()));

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

const blank = (text: string) => text.replace(/[^\n]/g, " ");

/** `INLINE_CODE` replacer: blanks escapes and code spans, keeps unmatched backtick runs. */
const blankCode = (match: string, escape?: string, codeRun?: string) =>
  escape || codeRun ? blank(match) : match;

/**
 * Blanks out fenced code blocks (``` or ~~~), code spans and backslash escapes, keeping
 * every line in place, so examples are not scanned for links or references.
 */
const maskCode = (markdown: string) => {
  let fence: string | undefined;

  return markdown
    .split("\n")
    .map(line => {
      const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];

      if (!fence) {
        fence = marker;
        return marker ? blank(line) : line.replace(INLINE_CODE, blankCode);
      }
      if (
        marker?.startsWith(fence) &&
        [...line.trim()].every(char => char === fence?.[0])
      ) {
        fence = undefined;
      }
      return blank(line);
    })
    .join("\n");
};

const normalizeLabel = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

/** Maps each reference definition label to its line; the first definition wins. */
const readDefinitions = (markdown: string) => {
  const lines = markdown.split("\n");
  const definitions = new Map<string, string>();

  maskCode(markdown)
    .split("\n")
    .forEach((line, index) => {
      const label = line.match(DEFINITION)?.[1];

      if (label && !definitions.has(normalizeLabel(label))) {
        definitions.set(normalizeLabel(label), lines[index].trim());
      }
    });

  return definitions;
};

/** Appends definitions from elsewhere in the changelog that the body references. */
const withReferencedDefinitions = (body: string, changelog: string) => {
  const own = readDefinitions(body);
  const used = new Set(
    [...maskCode(body).matchAll(/\[([^\]]+)\]/g)].map(match => normalizeLabel(match[1]))
  );
  const missing = [...readDefinitions(changelog)]
    .filter(([label]) => used.has(label) && !own.has(label))
    .map(([, line]) => line);

  return missing.length ? `${body}\n\n${missing.join("\n")}` : body;
};

/** Returns link and image targets outside code that are not absolute URLs. */
export const findRelativeLinks = (markdown: string) => {
  const text = maskCode(markdown);

  return LINK_TARGETS.flatMap(pattern =>
    [...text.matchAll(pattern)].map(match => match[1])
  ).filter(target => !/^(https?:\/\/|mailto:|\/\/)/i.test(target));
};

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

  const entries = sectionBody(section);

  if (!hasEntries(entries)) {
    throw new Error(`The [${version}] section of ${CHANGELOG} has no entries.`);
  }
  if (hasEntries(sectionBody(readChangelogSection(changelog, "Unreleased") ?? ""))) {
    throw new Error(
      `[Unreleased] in ${CHANGELOG} still has entries. Move them into [${version}].`
    );
  }

  const body = withReferencedDefinitions(entries, changelog);
  const relative = findRelativeLinks(body);

  if (relative.length) {
    throw new Error(
      `Relative links break on the GitHub release page. Use absolute URLs in [${version}] of ${CHANGELOG}, or put examples in fenced code: ${relative.join(", ")}`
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

const git = (repo: string, args: string[]) => {
  const result = spawnSync("git", args, { cwd: repo, encoding: "utf8" });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed:\n${result.stderr.trim()}`);
  }

  return result.stdout.trim();
};

/**
 * Reads the package version where HEAD forked from `ref`, not at `ref` itself: a branch cut
 * before a release on `ref` still has the old version, which is no bump.
 */
const versionAtForkPoint = (repo: string, ref: string) => {
  const forkPoint = git(repo, ["merge-base", ref, "HEAD"]);

  return readVersion(
    JSON.parse(git(repo, ["show", `${forkPoint}:${PACKAGE_JSON}`])) as PackageJson
  );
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
      branch: { type: "string" },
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

    const branchVersion = values.branch?.match(RELEASE_BRANCH)?.[1];

    if (values.branch !== undefined && !branchVersion) {
      log(
        `release notes preview: ${values.branch} is not a release-vX.Y.Z branch, skipped`
      );
      return;
    }

    try {
      const { version, repoUrl } = resolveRelease(repo, values.tag);

      if (branchVersion && branchVersion !== version) {
        throw new Error(
          `Branch ${values.branch} does not match ${PACKAGE_JSON} version ${version}.`
        );
      }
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

    if (values.base && versionAtForkPoint(repo, values.base) === version) {
      log(
        `release notes: ${PACKAGE_JSON} is still ${version} at the merge base with ${values.base}, skipped`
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
