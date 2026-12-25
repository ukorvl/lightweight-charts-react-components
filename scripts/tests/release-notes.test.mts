import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  findRelativeLinks,
  findUndefinedLabels,
  main,
  previousVersion,
  renderReleaseNotes,
  toRepoUrl,
} from "../release-notes.mts";
import { cutChangelog, findSections, splitUnreleased } from "../release.mts";
import {
  createTempDir,
  repoRoot,
  writeJsonFile,
  writeTextFile,
} from "./test-helpers.mts";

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

const run = (repo: string, args: string[], readContributors = (): string[] => []) => {
  const lines: string[] = [];
  main([...args, "--repo", repo], line => lines.push(line), readContributors);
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
    expect(toRepoUrl(`${REPO_URL}/`)).toBe(REPO_URL);
    expect(() => toRepoUrl(`${REPO_URL}/tree/main`)).toThrow("repository URL");
    expect(() => toRepoUrl(`https://example.com/?u=${REPO_URL}`)).toThrow(
      "repository URL"
    );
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

describe("findRelativeLinks", () => {
  it.each([
    ["an image inside a link", "[![a](./b.png)](https://e.co)", ["./b.png"]],
    ["a link around an image", "[![a](https://e.co/b.png)](./c)", ["./c"]],
    [
      "an image with a long alt text",
      "[![alt text](./b.png)](https://e.co)",
      ["./b.png"],
    ],
    [
      "a relative link with a URL inside",
      "[a](./b?u=https://e.co)",
      ["./b?u=https://e.co"],
    ],
    ["a link with a title", "[a](./b 'title')", ["./b"]],
    ["a link with a space before the target", "[a]( ./b )", ["./b"]],
    ["a root path and a query", "[a](/root) [b](?q)", ["/root", "?q"]],
    ["a tag that spans lines", "<a\n  class=x href=./b>a</a>", ["./b"]],
    ["an attribute with spaces around =", '<a href = "./b">a</a>', ["./b"]],
    ["a tag in upper case", "<A HREF='./b'>a</A>", ["./b"]],
    ["a definition in angle brackets", "[a]: <./b>", ["./b"]],
    ["a link inside a footnote", "a[^n]\n\n[^n]: see [b](./b)", ["./b"]],
  ])("reports %s", (_name, markdown, expected) => {
    expect(findRelativeLinks(markdown)).toEqual(expected);
  });

  it.each([
    ["an upper-case scheme", "[a](HTTPS://E.co) <img src=HTTP://E.co/a.png>"],
    ["an escaped opening bracket", "- \\[a](./b)"],
    ["an HTML comment", "<!-- [a](./b)\n<a href=./c> -->"],
    ["a comment that is never closed", "- a\n<!--\n[a](./b)"],
    ["attribute names in plain text", "- the href=value prop and src = file"],
    ["bracketed text with a colon", "[note]: some words here"],
    ["a label with a colon in the middle of a line", "- see [note]: ./text"],
    ["a footnote definition", "[^1]: ./not-a-link"],
    ["a fence in a list item", "- a\n\n  ```ts\n  [a](./b)\n  ```"],
    ["a fence on the list marker line", "- ```ts\n  [a](./b)\n  ```"],
    ["a fence in a nested list", "- a\n  - b\n    ~~~\n    [a](./b)\n    ~~~"],
    ["a fence in a numbered list", "10. a\n\n    ```\n    [a](./b)\n    ```"],
    ["a fence on a two-digit marker line", "10. ```\n    [a](./b)\n    ```"],
    ["unindented code in an indented fence", "  ```\n[a](./b)\n  ```"],
    ["a list marker inside a fence", "```\n- ```\n[a](./b)\n```"],
    ["a shorter fence inside a fence", "````\n```\n[a](./b)\n````"],
    ["a closing fence with an info string", "```\n```ts\n[a](./b)\n```"],
  ])("ignores %s", (_name, markdown) => {
    expect(findRelativeLinks(markdown)).toEqual([]);
  });

  it.each([
    ["a closed fence", "```\ncode\n```"],
    ["a longer closing fence", "```\ncode\n`````"],
    ["an indented closing fence with trailing spaces", "```\ncode\n  ```  "],
    ["a closing fence with trailing spaces", "- a\n  ```\n  code\n  ```  \n  text"],
    ["a closed fence in the same list item", "- a\n  ```\n  code\n  ```\n  [y](//e.co)"],
    ["a comment opener inside a line", "- a <!-- b"],
    ["a fence that the end of its list item closes", "- a\n  ```ts\n  code"],
    ["a blank line in a fenced list item", "- a\n  ```ts\n  a\n\n  b\n  ```"],
    ["inline code with three backticks", "```code``` text"],
    ["a comment", "<!--\ntext\n-->"],
    ["a comment opener in inline code", "- `<!--` marker"],
    ["bracketed text that is not a definition", "[note]: some words here"],
  ])("still checks the text after %s", (_name, before) => {
    expect(findRelativeLinks(`${before}\n- [x](./x)`)).toEqual(["./x"]);
  });

  it("stays fast on input that makes a careless pattern backtrack", () => {
    // Short enough to fail rather than hang if the exponential pattern comes back.
    const inputs = [
      `${"[a](b)".repeat(28)}](x)`,
      "[".repeat(20_000),
      "`".repeat(20_000),
      "<a ".repeat(2000),
      "```md\n".repeat(2000),
      `[a]: x "${"\\\\".repeat(5000)}`,
    ];
    const started = performance.now();

    for (const input of inputs) findRelativeLinks(input);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("findUndefinedLabels", () => {
  it.each([
    ["a full reference", "[guide][g]", ["g"]],
    ["a collapsed reference", "[guide][]", ["guide"]],
    ["a footnote", "note[^1]", ["^1"]],
    ["a definition without a target", "[guide][g]\n\n[g]:\n\ntext", ["g"]],
    [
      "a definition that is only an example",
      "[a][g]\n\n```\n[g]: https://e.co\n```",
      ["g"],
    ],
    ["a repeated label once", "[a][g] and [b][G]", ["g"]],
    [
      "labels of several characters",
      "[a][guide url] and b[^note]",
      ["guide url", "^note"],
    ],
    [
      "labels that differ by a space",
      "[a][my guide]\n\n[myguide]: https://e.co",
      ["my guide"],
    ],
    ["a footnote defined inside a line", "a[^n] and b [^n]: text", ["^n"]],
    ["a definition with text after the title", '[a][g]\n\n[g]: //e.co "t" text', ["g"]],
    ["a title with a blank line", '[a][g]\n\n[g]: //e.co "t\n \nt"', ["g"]],
    ["a title right after the target", '[a][g]\n\n[g]: <//e.co>"t"', ["g"]],
  ])("reports %s", (_name, markdown, expected) => {
    expect(findUndefinedLabels(markdown)).toEqual(expected);
  });

  it.each([
    ["a defined label in another case", "[a][My  Guide]\n\n[my guide]: https://e.co"],
    ["a label with outer spaces", "[a][ g ]\n\n[g]: https://e.co"],
    ["a defined footnote", "note[^1]\n\n[^1]: text"],
    ["a longer footnote label", "note[^note]\n\n[^note]: text"],
    ["a title in double quotes", '[a][g]\n\n[g]: //e.co   "a \\" b"  '],
    ["a title in parentheses", "[a][g]\n\n[g]: //e.co (a \\) b)"],
    ["a title on the next line", "[a][g]\n\n[g]: //e.co  \n  'a \\' b'"],
    ["a lone bracketed word", "- `chart` accepts [optional] and [x] items"],
    ["a task list", "- [ ] todo\n- [x] done"],
    ["an inline link", "[a](https://e.co)"],
    ["code", "- `items[0][1]` and `[a][]`"],
    ["an escaped bracket", "- items\\[0\\]\\[1\\]"],
  ])("accepts %s", (_name, markdown) => {
    expect(findUndefinedLabels(markdown)).toEqual([]);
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
        changelog({ current: "### Added\n- see [guide](../MIGRATION.md) [b](./b)\n" }),
        "2.7.0",
        REPO_URL
      )
    ).toThrow(
      "Use absolute URLs in [2.7.0] of lib/CHANGELOG.md, or put examples in fenced code: ../MIGRATION.md, ./b"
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

  it("appends only definitions used as reference labels", () => {
    const definitionsFor = (entry: string, footer: string) =>
      renderReleaseNotes(
        `${changelog({ current: `### Added\n- ${entry}\n` })}\n${footer}\n`,
        "2.7.0",
        REPO_URL
      )
        .replace(`### Added\n- ${entry}\n\n`, "")
        .replace(/\n*\*\*Full Changelog\*\*.*\n$/, "");
    const url = "https://example.com";

    // Link text is not a label, so its unrelated relative definition is not pulled in.
    expect(definitionsFor(`[guide](${url})`, "[guide]: ./old.md")).toBe("");
    expect(definitionsFor("[guide][g]", `[guide]: ./old.md\n[g]: ${url}`)).toBe(
      `[g]: ${url}`
    );
    expect(definitionsFor("[guide][the guide]", `[the guide]: ${url}`)).toBe(
      `[the guide]: ${url}`
    );
    expect(definitionsFor("[a][b][c]", `[a]: ./a\n[b]: ${url}\n[c]: ${url}`)).toBe(
      `[b]: ${url}\n[c]: ${url}`
    );
    expect(
      definitionsFor("[a][] and [b], ![c]", `[a]: ${url}\n[b]: ${url}\n[c]: ${url}`)
    ).toBe(`[a]: ${url}\n[b]: ${url}\n[c]: ${url}`);
    expect(
      definitionsFor("[![alt][img]][l]", `[alt]: ./x\n[img]: ${url}\n[l]: ${url}`)
    ).toBe(`[img]: ${url}\n[l]: ${url}`);
    // Labels made of code are compared by their text, not by the masked spaces.
    expect(definitionsFor("[`Two`]", `[\`One\`]: ./one.md\n[\`Two\`]: ${url}`)).toBe(
      `[\`Two\`]: ${url}`
    );
  });

  it("does not end the section at a heading inside fenced code", () => {
    const current =
      "### Added\n- entry\n\n```md\n## [example]\n- x\n```\n\n- after\n\n~~~md\n```\n## [other]\n```\n~~~~\n";

    expect(renderReleaseNotes(changelog({ current }), "2.7.0", REPO_URL)).toBe(
      `${current}\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0\n`
    );
  });

  it("keeps a definition whose destination or title is on the next line", () => {
    const render = (footer: string) =>
      renderReleaseNotes(
        `${changelog({ current: "### Added\n- see [guide][g] and [docs][d]\n" })}\n${footer}\n`,
        "2.7.0",
        REPO_URL
      );
    const definitions =
      "[g]:\n  https://example.com/guide\n[d]: <https://example.com/docs>\n  'The \\'full\\'\n  docs'";

    expect(render(definitions)).toBe(
      `### Added\n- see [guide][g] and [docs][d]\n\n${definitions}\n\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0\n`
    );
    expect(() => render("[g]:\n  ./guide.md\n[d]: https://example.com")).toThrow(
      "or put examples in fenced code: ./guide.md"
    );
    // Neither is a definition: no destination before the blank line, and text after the URL.
    expect(() =>
      render("[g]:\n\nhttps://example.com\n\n[d]: https://example.com docs")
    ).toThrow("References without a definition show as plain brackets");
  });

  it("names every reference and footnote that would show as plain brackets", () => {
    const render = (current: string, footer = "") =>
      renderReleaseNotes(`${changelog({ current })}\n${footer}\n`, "2.7.0", REPO_URL);

    expect(() => render("- see [guide][g], [docs][] and note[^1]\n")).toThrow(
      "(footnotes inside [2.7.0]), or put the text in code: g, docs, ^1"
    );
    // A footnote is not copied from the footer, so it has to be in the section.
    expect(() => render("- note[^1]\n", "[^1]: text")).toThrow("in code: ^1");
    expect(render("- note[^1]\n\n[^1]: text\n")).toContain("- note[^1]\n\n[^1]: text\n");
  });

  it("uses the first of two footer definitions with the same label", () => {
    const footer = "[g]: https://example.com/first\n[G]: https://example.com/second";
    const notes = renderReleaseNotes(
      `${changelog({ current: "- see [guide][g]\n" })}\n${footer}\n`,
      "2.7.0",
      REPO_URL
    );

    expect(notes).toContain("[g]: https://example.com/first");
    expect(notes).not.toContain("second");
  });

  it("finds footer definitions below an older entry with an unclosed fence", () => {
    const text = `${changelog({ current: "- see [guide][g]\n" })}- older\n  \`\`\`ts\n  code\n\n[g]: https://example.com/guide\n`;

    expect(renderReleaseNotes(text, "2.7.0", REPO_URL)).toContain(
      "[g]: https://example.com/guide"
    );
  });

  it.each([
    ["a fence", "- a\n\n```ts\ncode\n"],
    ["a tilde fence closed with backticks", "- a\n\n~~~\ncode\n```\n"],
    ["a fence closed by a shorter one", "- a\n\n````\ncode\n```\n"],
    ["a comment", "- a\n\n<!-- note\n"],
  ])("rejects %s left open, which would swallow the compare link", (_name, current) => {
    expect(() => renderReleaseNotes(changelog({ current }), "2.7.0", REPO_URL)).toThrow(
      "The [2.7.0] section of lib/CHANGELOG.md has a code block or HTML comment that is never closed."
    );
  });

  it("accepts a fence that the end of its list item closes", () => {
    const current = "- a\n\n  ```ts\n  code\n";

    expect(renderReleaseNotes(changelog({ current }), "2.7.0", REPO_URL)).toBe(
      `${current}\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0\n`
    );
  });

  it("rejects a version that has two sections instead of dropping the second", () => {
    const text = changelog().replace(
      "## [2.6.1]",
      "## [2.7.0] - 2026-11-08\n### Added\n- lost entry\n\n## [2.6.1]"
    );

    expect(() => renderReleaseNotes(text, "2.7.0", REPO_URL)).toThrow(
      'more than one "## [2.7.0]" section'
    );
    // The heading in an example is not a second section.
    expect(
      renderReleaseNotes(
        changelog({ current: "- a\n\n```md\n## [2.7.0]\n```\n" }),
        "2.7.0",
        REPO_URL
      )
    ).toContain("- a\n\n```md\n## [2.7.0]\n```");
  });

  it("does not count comments as entries", () => {
    const comment = "<!-- Add entries\nabove this line. -->\n";

    expect(() =>
      renderReleaseNotes(changelog({ current: comment }), "2.7.0", REPO_URL)
    ).toThrow("[2.7.0] section of lib/CHANGELOG.md has no entries");
    expect(
      renderReleaseNotes(changelog({ unreleased: comment }), "2.7.0", REPO_URL)
    ).toContain("- new fix");
  });

  it("ignores a section template in a comment", () => {
    const template = "<!--\n## [2.7.0] - YYYY-MM-DD\n- template\n-->\n\n";

    expect(renderReleaseNotes(`${template}${changelog()}`, "2.7.0", REPO_URL)).toBe(
      renderReleaseNotes(changelog(), "2.7.0", REPO_URL)
    );
  });

  it("matches the version exactly and works without an [Unreleased] section", () => {
    const text =
      "## [2.7.0-beta.1] - 2026-11-01\n- beta\n\n## [2.7.0]\n- stable\n\n## [12.7.0]\n- other\n";

    expect(renderReleaseNotes(text, "2.7.0", REPO_URL)).toBe(
      `- stable\n\n**Full Changelog**: ${REPO_URL}/compare/v12.7.0...v2.7.0\n`
    );
    expect(renderReleaseNotes(text, "2.7.0-beta.1", REPO_URL)).toContain("- beta");
    expect(() => renderReleaseNotes(text, "2.7", REPO_URL)).toThrow('no "## [2.7]"');
    expect(() => renderReleaseNotes(text, "2x7.0", REPO_URL)).toThrow('no "## [2x7.0]"');
  });

  it.each([
    ["plain entries", "### Fixed\n- a\n- b"],
    ["several groups", "### Added\n- a\n\n### Fixed\n- b"],
    ["prose and nested lists", "Intro text.\n\n### Changed\n- a\n  - nested\n\n  more"],
    ["code", "### Added\n- a\n\n  ```md\n  ## [2.7.0]\n  [x](./x)\n  ```\n- b"],
    ["replacement patterns", "- a $& b $1 c $$ d `$'`"],
  ])("publishes exactly what release prepare cut: %s", (_name, entries) => {
    const cut = cutChangelog(
      `# Changelog\n\n## [Unreleased]\n${entries}\n\n## [2.6.1] - 2026-10-31\n- old\n`,
      "2.7.0",
      "2026-11-09"
    );

    expect(renderReleaseNotes(cut ?? "", "2.7.0", REPO_URL)).toBe(
      `${entries}\n\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0\n`
    );
  });

  it("accepts every released version of the real changelog", () => {
    const { head, rest } = splitUnreleased(
      readFileSync(path.join(repoRoot, "lib/CHANGELOG.md"), "utf8")
    );
    const versions = findSections(rest).map(({ name }) => name);

    expect(versions.length).toBeGreaterThan(1);
    for (const version of versions) {
      expect(renderReleaseNotes(`${head}\n${rest}`, version, REPO_URL)).not.toMatch(
        /^## \[/m
      );
    }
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
    expect(readFileSync(out, "utf8")).toBe(
      `## Release notes preview\n\nThe GitHub release \`v2.7.0\` will be published with the text below, taken from the \`[2.7.0]\` section of \`lib/CHANGELOG.md\`.\n\n---\n\n${renderReleaseNotes(changelog(), "2.7.0", REPO_URL)}`
    );
  });

  it("mentions contributors in the release but only names them in the preview", () => {
    const repo = setupRepo();
    const out = path.join(repo, "preview.md");
    const readContributors = vi.fn(() => ["ukorvl", "octo-cat"]);
    const body = (contributors: string) =>
      `### Fixed\n- new fix\n\n**Contributors**: ${contributors}\n\n**Full Changelog**: ${REPO_URL}/compare/v2.6.1...v2.7.0`;

    expect(run(repo, ["render"], readContributors)).toBe(body("@ukorvl, @octo-cat"));
    run(repo, ["preview", "--out", out], readContributors);
    expect(readFileSync(out, "utf8")).toContain(body("`@ukorvl`, `@octo-cat`"));
    expect(readContributors.mock.calls).toEqual([
      [repo, REPO_URL, "v2.6.1"],
      [repo, REPO_URL, "v2.6.1"],
    ]);
  });

  it("does not look up contributors without a need", () => {
    const readContributors = vi.fn(() => ["ukorvl"]);

    // The first version has nothing to compare with.
    expect(run(setupRepo("2.6.1"), ["render"], readContributors)).toBe(
      "### Fixed\n- old fix"
    );
    run(setupRepo(), ["check"], readContributors);
    expect(() => run(setupRepo("2.8.0"), ["render"], readContributors)).toThrow(
      'no "## [2.8.0]" section'
    );
    expect(readContributors).not.toHaveBeenCalled();
  });

  it("reads each commit author since the previous tag once through gh", () => {
    const repo = setupRepo();
    const bin = createTempDir();
    const gh = (script: string) => {
      writeTextFile(path.join(bin, "gh"), `#!/bin/sh\n${script}\n`);
      chmodSync(path.join(bin, "gh"), 0o755);
    };
    const render = () => {
      const lines: string[] = [];
      main(["render", "--repo", repo], line => lines.push(line));
      return lines.join("\n");
    };

    git(repo, "init", "--quiet", "-b", "main");
    commitAll(repo, "init");
    const head = git(repo, "rev-parse", "HEAD").toString().trim();
    const originalPath = process.env.PATH;
    process.env.PATH = `${bin}${path.delimiter}${originalPath}`;

    try {
      gh(`printf '%s\\n' "$@" > "${bin}/args"; printf 'ukorvl\\nocto-cat\\nukorvl\\n'`);
      expect(render()).toContain("**Contributors**: @ukorvl, @octo-cat\n");
      expect(readFileSync(path.join(bin, "args"), "utf8")).toContain(
        `repos/owner/repo/compare/v2.6.1...${head}?per_page=100\n`
      );

      gh("");
      expect(render()).not.toContain("Contributors");

      gh("echo 'HTTP 404' >&2; exit 1");
      expect(render).toThrow(/^gh api .* failed:\nHTTP 404$/);
    } finally {
      process.env.PATH = originalPath;
    }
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

  it("compares with the merge base, not with the first parent or the base tip", () => {
    const repo = setupRepo("2.6.1", changelog());

    git(repo, "init", "--quiet", "-b", "main");
    commitAll(repo, "init");
    git(repo, "checkout", "--quiet", "-b", "release-v2.7.0");
    writePackage(repo, "2.7.0");
    commitAll(repo, "chore: v2.7.0");
    writeTextFile(path.join(repo, "later.txt"), "later\n");
    commitAll(repo, "docs: later commit");

    expect(run(repo, ["check", "--base", "main"])).toBe(
      "release notes: [2.7.0] section of lib/CHANGELOG.md is valid"
    );

    // The base moved to the same version, but this branch still is the one that bumps it.
    git(repo, "checkout", "--quiet", "main");
    writePackage(repo, "2.7.0");
    commitAll(repo, "chore: another v2.7.0");
    git(repo, "checkout", "--quiet", "release-v2.7.0");
    expect(run(repo, ["check", "--base", "main"])).toContain("is valid");
  });

  it("fails when the base has no common history or no package.json", () => {
    const repo = setupRepo();

    git(repo, "init", "--quiet", "-b", "main");
    commitAll(repo, "init");
    git(repo, "checkout", "--quiet", "--orphan", "other");
    commitAll(repo, "unrelated");
    expect(() => run(repo, ["check", "--base", "main"])).toThrow(
      "git merge-base main HEAD failed"
    );

    git(repo, "rm", "--quiet", "--cached", "lib/package.json");
    git(repo, "commit", "--quiet", "-m", "remove package.json");
    expect(() => run(repo, ["check", "--base", "HEAD"])).toThrow(
      ":lib/package.json failed"
    );
  });

  it("previews a branch whose version has several digits in every part", () => {
    const repo = setupRepo("10.12.14", changelog().replace("2.7.0", "10.12.14"));
    const out = path.join(repo, "preview.md");

    expect(run(repo, ["preview", "--branch", "release-v10.12.14", "--out", out])).toBe(
      `release notes preview: v10.12.14 -> ${out}`
    );
  });

  it("replaces a stale preview with the current error", () => {
    const repo = setupRepo();
    const out = path.join(repo, "preview.md");
    run(repo, ["preview", "--out", out]);
    writeChangelog(repo, changelog({ current: "- see [a](./a)\n" }));

    expect(() => run(repo, ["preview", "--out", out])).toThrow("Relative links");
    expect(readFileSync(out, "utf8")).toBe(
      "## Release notes preview\n\nCannot build the release notes from `lib/CHANGELOG.md`:\n\nRelative links break on the GitHub release page. Use absolute URLs in [2.7.0] of lib/CHANGELOG.md, or put examples in fenced code: ./a\n\nFix the changelog and push again.\n"
    );
  });

  it.each([
    ["no version", { repository: REPO_URL }, "lib/package.json has no version"],
    ["a numeric version", { version: 2, repository: REPO_URL }, "has no version"],
    ["no repository", { version: "2.7.0" }, "https://github.com repository URL"],
  ])("reports a package.json with %s in the preview", (_name, packageJson, message) => {
    const repo = setupRepo();
    const out = path.join(repo, "preview.md");
    writeJsonFile(path.join(repo, "lib/package.json"), packageJson);

    expect(() => run(repo, ["preview", "--out", out])).toThrow(message);
    expect(readFileSync(out, "utf8")).toContain(message);
  });

  it.each([
    "release-v2.7",
    "release-v2.7.0.1",
    "release-v2.7.0-rc.1",
    "release-vX.Y.Z",
    "xrelease-v2.7.0",
    "fork/release-v2.7.0",
    "Release-v2.7.0",
    "",
  ])("does not treat %j as a release branch", branch => {
    const repo = setupRepo();
    const out = path.join(repo, "preview.md");

    expect(run(repo, ["preview", "--branch", branch, "--out", out])).toContain("skipped");
    expect(existsSync(out)).toBe(false);
  });

  it("rejects unknown commands, options and extra arguments", () => {
    const repo = setupRepo();

    expect(() => run(repo, [])).toThrow("Usage: node scripts/release-notes.mts");
    expect(() => run(repo, ["publish"])).toThrow("Usage: node scripts/release-notes.mts");
    expect(() => run(repo, ["render", "extra"])).toThrow("Unexpected arguments: extra");
    expect(() => run(repo, ["render", "--dry-run"])).toThrow("--dry-run");
    expect(() => run(repo, ["check", "--base"])).toThrow("--base");
  });
});

describe("release-notes process", () => {
  /** Copies the scripts into a repo without node_modules, where the workflows run them. */
  const setupScripts = () => {
    const root = setupRepo();

    for (const file of [
      "common.mts",
      "check-versions-in-sync.mts",
      "release.mts",
      "release-notes.mts",
    ]) {
      cpSync(path.join(repoRoot, "scripts", file), path.join(root, "scripts", file));
    }

    return (args: string[]) =>
      spawnSync("node", ["scripts/release-notes.mts", ...args], {
        cwd: root,
        encoding: "utf8",
      });
  };

  it("runs without installed dependencies and reports through the exit code", () => {
    const execute = setupScripts();

    expect(execute(["check"])).toMatchObject({
      status: 0,
      stdout: "release notes: [2.7.0] section of lib/CHANGELOG.md is valid\n",
      stderr: "",
    });
    expect(execute(["check", "--tag", "v1.0.0"])).toMatchObject({
      status: 1,
      stdout: "",
      stderr: "Tag v1.0.0 does not match lib/package.json version 2.7.0.\n",
    });
  });
});
