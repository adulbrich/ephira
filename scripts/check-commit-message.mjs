/**
 * The commit-message rule in AGENTS.md, as a check: a Conventional Commits
 * subject with a lowercase imperative, plus the published-text rules from
 * `check-prose.mjs` (no emdash, no emoji, no session link) over the whole
 * message.
 *
 * One implementation, four callers. lefthook runs it at `commit-msg`, CI runs
 * it over every commit a pull request adds (`--range`) and over the pull
 * request's title, which a squash merge makes the subject on main, and the
 * Claude Code `guard-git` hook runs it on the text of a `git commit` before the
 * commit exists, so `--no-verify` does not get a bad message past an agent.
 *
 * Usage:
 *   node scripts/check-commit-message.mjs <file>          the COMMIT_EDITMSG path
 *   node scripts/check-commit-message.mjs --stdin         a message on stdin
 *   node scripts/check-commit-message.mjs --range <a..b>  every commit in a range
 *
 * Only the file form strips git's comment template and scissors block,
 * because only COMMIT_EDITMSG carries them.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  describeViolation,
  findPublishedViolations,
  gitLines,
} from "./check-prose.mjs";

const TYPES = [
  "feat",
  "fix",
  "docs",
  "test",
  "refactor",
  "style",
  "perf",
  "build",
  "ci",
  "chore",
];

/**
 * `type(scope)!: subject`, scope optional. "Lowercase imperative" is checked
 * as "does not start with a capital letter", so a subject may lead with a
 * digit, a quote or an identifier in backticks.
 */
const SUBJECT = new RegExp(
  `^(?:${TYPES.join("|")})(?:\\([a-z0-9-]+\\))?!?: (?!\\p{Lu})\\S`,
  "u",
);

/**
 * Subjects written by git, GitHub and Dependabot, which the rule does not
 * reach: the merge commits git and GitHub write, git's revert, and
 * Dependabot's capitalized "Bump". Autosquash markers are not exempt: GitHub
 * titles a one-commit pull request after its commit, and a squash merge lands
 * that title on main as written.
 */
const EXEMPT_SUBJECT =
  /^(?:Merge (?:branch|remote-tracking branch|commit|tag|pull request #\d+|[0-9a-f]{7,40} into) |Revert "|Reapply "|(?:chore|build)\(deps(?:-dev)?\): Bump )/;

/**
 * The comment block git writes into the editor, and only then: a commit's
 * template, or a merge's.
 */
const EDITOR_TEMPLATE = /^# Please enter (?:the|a) commit message/m;

const SCISSORS = /^# -{8,} >8 -{8,}$/m;

/**
 * COMMIT_EDITMSG as git will record it. Git strips `#` lines only when it
 * opened an editor, which is when it wrote its template; a `-m` message keeps
 * a line such as `#123 ...`, and CI's `--range` sees it, so this does too.
 */
function stripCommentary(message) {
  const scissors = SCISSORS.exec(message);
  const body = scissors ? message.slice(0, scissors.index) : message;
  if (!EDITOR_TEMPLATE.test(body)) {
    return body;
  }
  return body
    .split("\n")
    .filter((line) => !line.startsWith("#"))
    .join("\n");
}

/**
 * Every problem with `message`, as strings a committer can act on. Empty
 * means the message passes.
 */
export function checkCommitMessage(message) {
  const problems = findPublishedViolations(message).map(describeViolation);

  const subject =
    message.split("\n").find((line) => line.trim().length > 0) ?? "";
  if (subject.length === 0) {
    problems.push("the message is empty");
  } else if (!(EXEMPT_SUBJECT.test(subject) || SUBJECT.test(subject))) {
    problems.push(
      `subject "${subject}" is not "type(scope): lowercase imperative" with type one of ${TYPES.join(", ")}`,
    );
  }

  return problems;
}

const RULE =
  "Commit rule: type(scope): lowercase imperative subject, no emdash, no emoji, no session link. See AGENTS.md.\n";

function report(label, problems) {
  for (const problem of problems) {
    process.stderr.write(`${label}: ${problem}\n`);
  }
}

function main(argv) {
  const [mode, range] = argv;
  let failed = false;

  if (mode === "--range") {
    // Merge commits are walked too: their subject is exempt, but the prose
    // rule and the session link still reach their body.
    for (const sha of gitLines(["log", "--format=%H", range])) {
      const message = execFileSync("git", ["log", "-1", "--format=%B", sha], {
        encoding: "utf8",
      });
      const problems = checkCommitMessage(message);
      if (problems.length > 0) {
        failed = true;
        report(sha.slice(0, 7), problems);
      }
    }
  } else {
    const message =
      mode === "--stdin"
        ? readFileSync(0, "utf8")
        : stripCommentary(readFileSync(mode, "utf8"));
    const problems = checkCommitMessage(message);
    failed = problems.length > 0;
    report("commit message", problems);
  }

  if (failed) {
    process.stderr.write(RULE);
    process.exit(1);
  }
}

if (
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].split("/").pop())
) {
  main(process.argv.slice(2));
}
