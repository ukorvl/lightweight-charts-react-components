#!/usr/bin/env node
/**
 * Builds GitHub release notes from `lib/CHANGELOG.md`, the single source of release notes.
 *
 * Usage: node scripts/release-notes.mts <command> [--repo <path>] [--tag <vX.Y.Z>]
 *   render [--out <file>]
 *       Print (or write) the GitHub release body: the `[X.Y.Z]` section without its heading,
 *       followed by the contributors and a compare link, both since the previous changelog
 *       version. GitHub shows its Contributors block only for users `@mentioned` in the body.
 *   preview --out <file> [--branch <name>]
 *       Write the release PR comment: a short header and the release body, or the validation
 *       error. The body is exact, except that contributors are in inline code, so the comment
 *       does not notify them. It still exits 1 on an invalid changelog so the job fails. With
 *       `--branch`, a branch that is not `release-vX.Y.Z` is skipped without writing `--out`,
 *       and X.Y.Z must be the package version.
 *   check [--base <git-ref>]
 *       Validate only. With `--base`, skip when `lib/package.json` has the same version at the
 *       merge base of that ref and HEAD, so only PRs that bump the version need a valid
 *       changelog section, also when the base has released since the branch was cut.
 *
 * Inputs: `lib/package.json` (version, repository URL) and `lib/CHANGELOG.md`. `--tag` is the
 * release tag and must be `v` plus the package version; without it the package version is used.
 * Validation: there is one version section, it has entries and no code block or comment left
 * open, and `[Unreleased]` has no entries (headings and comments alone do not count). Link
 * targets in inline links, reference definitions and HTML `href`/`src` are absolute, because
 * relative links break on the GitHub release page. Fenced code, inline code and comments are
 * not scanned; indented code is, since in a list-heavy changelog that indent is list content.
 * Reference definitions the section uses but that live elsewhere in the changelog (a footer)
 * are appended to the body, so its reference links resolve on the release page too. A
 * reference or footnote that is still undefined is an error.
 * Contributors: `render` and `preview` ask the GitHub API through `gh` for the authors of the
 * commits between the previous version's tag and HEAD, so they need `gh` with a token
 * (`GH_TOKEN` in workflows) and a pushed HEAD. Bots, co-authors and authors whose email has no
 * GitHub account are left out. A failed request is an error.
 * Outputs: text on stdout or in `--out`; errors on stderr with exit code 1.
 * Details: no npm packages are used, so workflows run it right after `setup-node`, without
 * installing dependencies. The previous version comes from the changelog, not from git tags.
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { getErrorMessage, isMainModule } from "./common.mts";
import {
  findSections,
  hasEntries,
  readChangelogSection,
  runOrThrow,
} from "./release.mts";

const CHANGELOG = "lib/CHANGELOG.md";
const PACKAGE_JSON = "lib/package.json";

const USAGE = `Usage: node scripts/release-notes.mts <command> [--repo <path>] [--tag <vX.Y.Z>]
  render [--out <file>]
  preview --out <file> [--branch <name>]
  check [--base <git-ref>]`;

/** The branch `scripts/release.mts` releases from; captures the version. */
const RELEASE_BRANCH = /^release-v(\d+\.\d+\.\d+)$/;

/**
 * The target of an inline link or image. The lookbehind finds the bracket that opens the link
 * text, which may hold another link or image, so an escaped `\[text](url)` does not match.
 */
const INLINE_TARGET = /(?<=\[(?:[^[\]]|\[[^[\]]*\])*)\]\(\s*<?([^)\s>]+)/g;

/** The `href` or `src` of an HTML tag; the lookbehind skips `href=` in plain text. */
const HTML_TARGET = /(?<=<[a-z][^<>]*\s)(?:href|src)\s*=\s*["']?([^"'\s>]+)/gi;

/** The start of a reference definition (not a footnote), up to the colon after its label. */
const DEFINITION_LABEL = /^ {0,3}\[(?!\^)[^\]\n]+\]:/gm;

/**
 * Brackets that can hold a reference label: the second pair of `[text][label]`, and
 * `[label][]` or `[label]`. The text of `[text](url)` and `[text][label]` is not a label.
 */
const REFERENCE_LABEL = /(?<=\])\[[^[\]]+\]|\[[^[\]]+\](?!\(|\[[^\]])/g;

/**
 * Labels that show as literal brackets when undefined: `[text][label]`, `[label][]` and the
 * footnote `[^label]`. A lone `[label]` is not here, since it is often meant literally.
 */
const REQUIRED_LABEL =
  /(?<=\])\[[^[\]]+\](?!\()|\[[^[\]]+\](?=\[\])|\[\^[^[\]\s]+\](?!:)/g;

const FOOTNOTE_DEFINITION = /^ {0,3}\[\^[^\]\s]+\](?=:)/gm;

/**
 * The rest of a definition after its label, as CommonMark allows it: a destination, which is
 * captured, then an optional quoted or parenthesized title. Each may start on the next line,
 * and a title may span lines.
 */
const DEFINITION_TARGET =
  /^[ \t]*(?:\n[ \t]*)?(<[^<>\n]*>|[^\s<]\S*)(?:(?:[ \t]+|[ \t]*\n[ \t]*)(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\((?:\\[\s\S]|[^()\\])*\)))?[ \t]*(?:\n|$)/;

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
  const sections = findSections(changelog);
  const index = sections.findIndex(({ name }) => name === version);

  return index === -1 ? undefined : sections[index + 1]?.name;
};

const blank = (text: string) => text.replace(/[^\n]/g, " ");

/** `INLINE_CODE` replacer: blanks escapes and code spans, keeps unmatched backtick runs. */
const blankCode = (match: string, escape?: string, codeRun?: string) =>
  escape || codeRun ? blank(match) : match;

/** The indent and list markers a line starts with. */
const LINE_PREFIX = /^(?:[ \t]|(?:[-*+]|\d{1,9}[.)])[ \t])*/;

/** A fence and its info string. A backtick fence with more backticks is inline code. */
const FENCE = /^(`{3,}(?!.*`)|~{3,})(.*)$/;

/** Blanks out fenced code blocks, also in list items, where the end of the item closes them. */
const maskFences = (markdown: string) => {
  /** Content columns of the list items that are open at the current line. */
  const items: number[] = [];
  let fence: { marker: string; depth: number } | undefined;

  return markdown
    .split("\n")
    .map(line => {
      if (!line.trim()) return line;

      const [prefix] = line.match(LINE_PREFIX) ?? [""];
      const [, marker = "", info = ""] = line.slice(prefix.length).match(FENCE) ?? [];

      while ((items.at(-1) ?? 0) > line.search(/\S/)) items.pop();
      if (fence && items.length < fence.depth) fence = undefined;
      if (fence) {
        if (marker.startsWith(fence.marker) && !info.trim() && !prefix.trim()) {
          fence = undefined;
        }
        return blank(line);
      }
      if (prefix.trim()) items.push(prefix.length);
      if (!marker) return line;
      fence = { marker, depth: items.length };
      return blank(line);
    })
    .join("\n");
};

/** An HTML comment. One that starts a line and is never closed hides the rest of the text. */
const COMMENT = /<!--[\s\S]*?-->|^ {0,3}<!--(?![\s\S]*?-->)[\s\S]*/gm;

/**
 * Blanks out code, HTML comments and backslash escapes, keeping every other character in
 * place, so examples are not scanned for links or references.
 */
const maskCode = (markdown: string) =>
  maskFences(markdown).replace(INLINE_CODE, blankCode).replace(COMMENT, blank);

/** Turns `[Some  Label]` into `some label`, the form in which labels are compared. */
const normalizeLabel = (brackets: string) =>
  brackets.trim().slice(1, -1).trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Maps each reference definition label to its destination and its full text, which includes a
 * destination or title on the following lines; the first definition wins.
 */
const readDefinitions = (markdown: string) => {
  const definitions = new Map<string, { target: string; text: string }>();

  for (const match of maskCode(markdown).matchAll(DEFINITION_LABEL)) {
    // Masking keeps offsets, so the text itself comes from the original markdown.
    const targetStart = match.index + match[0].length;
    // A definition cannot contain a blank line.
    const [rest] = markdown.slice(targetStart).split(/\n[ \t]*\n/, 1);
    const definition = rest.match(DEFINITION_TARGET);
    const label = normalizeLabel(markdown.slice(match.index, targetStart - 1));

    if (definition && !definitions.has(label)) {
      definitions.set(label, {
        target: definition[1].replace(/^<|>$/g, ""),
        text: markdown.slice(match.index, targetStart + definition[0].length).trim(),
      });
    }
  }

  return definitions;
};

/** Finds bracketed labels outside code. Masking keeps offsets, so labels made of code work. */
const findLabels = (markdown: string, pattern: RegExp) =>
  new Set(
    [...maskCode(markdown).matchAll(pattern)].map(({ index, 0: brackets }) =>
      normalizeLabel(markdown.slice(index, index + brackets.length))
    )
  );

/** Appends definitions from elsewhere in the changelog that the body references. */
const withReferencedDefinitions = (body: string, changelog: string) => {
  const own = readDefinitions(body);
  const used = findLabels(body, REFERENCE_LABEL);
  const missing = [...readDefinitions(changelog)]
    .filter(([label]) => used.has(label) && !own.has(label))
    .map(([, { text }]) => text);

  return missing.length ? `${body}\n\n${missing.join("\n")}` : body;
};

/** Returns reference and footnote labels outside code that have no definition. */
export const findUndefinedLabels = (markdown: string) => {
  const footnotes = findLabels(markdown, FOOTNOTE_DEFINITION);
  const definitions = readDefinitions(markdown);

  return [...findLabels(markdown, REQUIRED_LABEL)].filter(
    label => !definitions.has(label) && !footnotes.has(label)
  );
};

/** Returns link and image targets outside code that are not absolute URLs. */
export const findRelativeLinks = (markdown: string) => {
  const text = maskCode(markdown);
  const targets = [
    ...[...text.matchAll(INLINE_TARGET)].map(match => match[1]),
    ...[...readDefinitions(markdown).values()].map(({ target }) => target),
    ...[...text.matchAll(HTML_TARGET)].map(match => match[1]),
  ];

  return targets.filter(target => !/^(https?:\/\/|mailto:|\/\/)/i.test(target));
};

/**
 * Validates the changelog for `version` and returns the GitHub release body. `mentions` are the
 * contributors as they should appear in it.
 */
export const renderReleaseNotes = (
  changelog: string,
  version: string,
  repoUrl: string,
  mentions: string[] = []
) => {
  const section = readChangelogSection(changelog, version);

  if (!section) {
    throw new Error(`${CHANGELOG} has no "## [${version}]" section.`);
  }
  if (findSections(changelog).filter(({ name }) => name === version).length > 1) {
    throw new Error(
      `${CHANGELOG} has more than one "## [${version}]" section. Merge them into one.`
    );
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

  // Whatever follows the entries, like the compare link, would be swallowed.
  if (!maskCode(`${entries}\nend`).endsWith("end")) {
    throw new Error(
      `The [${version}] section of ${CHANGELOG} has a code block or HTML comment that is never closed.`
    );
  }

  const body = withReferencedDefinitions(entries, changelog);
  const undefinedLabels = findUndefinedLabels(body);

  if (undefinedLabels.length) {
    throw new Error(
      `References without a definition show as plain brackets. Define them in ${CHANGELOG} (footnotes inside [${version}]), or put the text in code: ${undefinedLabels.join(", ")}`
    );
  }

  const relative = findRelativeLinks(body);

  if (relative.length) {
    throw new Error(
      `Relative links break on the GitHub release page. Use absolute URLs in [${version}] of ${CHANGELOG}, or put examples in fenced code: ${relative.join(", ")}`
    );
  }

  const contributors = mentions.length
    ? `\n\n**Contributors**: ${mentions.join(", ")}`
    : "";
  const previous = previousVersion(changelog, version);
  const compare = previous
    ? `\n\n**Full Changelog**: ${repoUrl}/compare/v${previous}...v${version}`
    : "";

  return `${body}${contributors}${compare}\n`;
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

const git = (repo: string, args: string[]) => runOrThrow("git", args, repo);

/** Returns the GitHub logins of the people who authored commits between `tag` and HEAD. */
const fetchContributors = (repo: string, repoUrl: string, tag: string) => {
  const { pathname } = new URL(repoUrl);
  const head = git(repo, ["rev-parse", "HEAD"]);
  const logins = runOrThrow(
    "gh",
    [
      "api",
      "--paginate",
      `repos${pathname}/compare/${tag}...${head}?per_page=100`,
      "--jq",
      '.commits[].author | select(.type == "User") | .login',
    ],
    repo
  );

  return [...new Set(logins.split("\n").filter(Boolean))];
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
  log: (line: string) => void = line => process.stdout.write(`${line}\n`),
  readContributors = fetchContributors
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

  /** Renders the body with the contributors since the previous version, if there is one. */
  const renderWithContributors = (
    version: string,
    repoUrl: string,
    toMention: (login: string) => string
  ) => {
    const changelog = readChangelog(repo);
    // Validates the changelog first, so its errors do not depend on the GitHub API.
    renderReleaseNotes(changelog, version, repoUrl);
    const previous = previousVersion(changelog, version);
    const logins = previous ? readContributors(repo, repoUrl, `v${previous}`) : [];

    return renderReleaseNotes(changelog, version, repoUrl, logins.map(toMention));
  };

  if (command === "render") {
    const { version, repoUrl } = resolveRelease(repo, values.tag);
    const notes = renderWithContributors(version, repoUrl, login => `@${login}`);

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
        buildPreview(
          version,
          renderWithContributors(version, repoUrl, login => `\`@${login}\``)
        )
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
