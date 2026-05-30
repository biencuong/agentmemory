import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveProject, normalizeGitRemote } from "../src/hooks/_project.js";

describe("resolveProject — hook project basename resolver", () => {
  const originalEnv = process.env.AGENTMEMORY_PROJECT_NAME;
  const originalRemoteFlag = process.env.AGENTMEMORY_PROJECT_FROM_REMOTE;

  beforeEach(() => {
    delete process.env.AGENTMEMORY_PROJECT_NAME;
    delete process.env.AGENTMEMORY_PROJECT_FROM_REMOTE;
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.AGENTMEMORY_PROJECT_NAME;
    } else {
      process.env.AGENTMEMORY_PROJECT_NAME = originalEnv;
    }
    if (originalRemoteFlag === undefined) {
      delete process.env.AGENTMEMORY_PROJECT_FROM_REMOTE;
    } else {
      process.env.AGENTMEMORY_PROJECT_FROM_REMOTE = originalRemoteFlag;
    }
  });

  it("AGENTMEMORY_PROJECT_NAME env wins over everything", () => {
    process.env.AGENTMEMORY_PROJECT_NAME = "my-override";
    expect(resolveProject("/var/log")).toBe("my-override");
    expect(resolveProject(process.cwd())).toBe("my-override");
  });

  it("trims whitespace on env override", () => {
    process.env.AGENTMEMORY_PROJECT_NAME = "  spaced  ";
    expect(resolveProject("/var/log")).toBe("spaced");
  });

  it("ignores empty env override", () => {
    process.env.AGENTMEMORY_PROJECT_NAME = "   ";
    const repoBasename = "agentmemory";
    expect(resolveProject(process.cwd())).toBe(repoBasename);
  });

  it("returns git toplevel basename when cwd is inside a repo", () => {
    const top = resolveProject(process.cwd());
    expect(top).toBe("agentmemory");
  });

  it("returns git toplevel basename from a nested subdir", () => {
    const nested = join(process.cwd(), "src", "hooks");
    expect(resolveProject(nested)).toBe("agentmemory");
  });

  it("falls back to basename(cwd) when not in a git repo", () => {
    const dir = mkdtempSync(join(tmpdir(), "amem-noproj-"));
    try {
      expect(resolveProject(dir)).toBe(dir.split("/").pop());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("defaults to process.cwd() when no cwd argument given", () => {
    expect(resolveProject()).toBe("agentmemory");
  });

  it("defaults to process.cwd() when cwd argument is empty", () => {
    expect(resolveProject("")).toBe("agentmemory");
    expect(resolveProject("   ")).toBe("agentmemory");
  });

  it("ignores the remote flag by default (basename behavior unchanged)", () => {
    // Flag unset -> still basename even though this repo has a remote.
    expect(resolveProject(process.cwd())).toBe("agentmemory");
  });

  it("uses git remote identity when AGENTMEMORY_PROJECT_FROM_REMOTE is set", () => {
    let origin: string;
    try {
      origin = execSync("git config --get remote.origin.url", {
        cwd: process.cwd(),
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 500,
      })
        .toString()
        .trim();
    } catch {
      return; // no remote in this checkout — nothing to assert
    }
    const expected = normalizeGitRemote(origin);
    if (!expected) return;
    process.env.AGENTMEMORY_PROJECT_FROM_REMOTE = "1";
    expect(resolveProject(process.cwd())).toBe(expected);
  });

  it("remote mode falls back to basename when there is no remote", () => {
    process.env.AGENTMEMORY_PROJECT_FROM_REMOTE = "1";
    const dir = mkdtempSync(join(tmpdir(), "amem-noremote-"));
    try {
      // not a git repo at all -> cwd basename
      expect(resolveProject(dir)).toBe(dir.split("/").pop());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("env override still wins over remote mode", () => {
    process.env.AGENTMEMORY_PROJECT_FROM_REMOTE = "1";
    process.env.AGENTMEMORY_PROJECT_NAME = "explicit";
    expect(resolveProject(process.cwd())).toBe("explicit");
  });
});

describe("normalizeGitRemote — git URL -> host/org/repo", () => {
  it("https with .git", () => {
    expect(normalizeGitRemote("https://github.com/devon3000/chessboard.git")).toBe(
      "github.com/devon3000/chessboard",
    );
  });

  it("https without .git", () => {
    expect(normalizeGitRemote("https://github.com/devon3000/chessboard")).toBe(
      "github.com/devon3000/chessboard",
    );
  });

  it("scp-style ssh", () => {
    expect(normalizeGitRemote("git@github.com:devon3000/chessboard.git")).toBe(
      "github.com/devon3000/chessboard",
    );
  });

  it("ssh:// url", () => {
    expect(normalizeGitRemote("ssh://git@github.com/devon3000/chessboard.git")).toBe(
      "github.com/devon3000/chessboard",
    );
  });

  it("git:// url", () => {
    expect(normalizeGitRemote("git://github.com/devon3000/chessboard.git")).toBe(
      "github.com/devon3000/chessboard",
    );
  });

  it("strips embedded credentials", () => {
    expect(
      normalizeGitRemote("https://user:token@github.com/devon3000/chessboard.git"),
    ).toBe("github.com/devon3000/chessboard");
  });

  it("lowercases host and drops port", () => {
    expect(normalizeGitRemote("https://GitHub.com:443/Org/Repo.git")).toBe(
      "github.com/Org/Repo",
    );
  });

  it("handles nested groups (gitlab subgroups)", () => {
    expect(
      normalizeGitRemote("git@gitlab.com:group/subgroup/proj.git"),
    ).toBe("gitlab.com/group/subgroup/proj");
  });

  it("returns null for empty / unparseable input", () => {
    expect(normalizeGitRemote("")).toBeNull();
    expect(normalizeGitRemote(null)).toBeNull();
    expect(normalizeGitRemote("not-a-url")).toBeNull();
  });
});
