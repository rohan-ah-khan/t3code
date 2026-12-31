import { expect, it } from "vite-plus/test";
import { deriveTurnChangedFiles } from "./turnChangedFiles";

const edit = (id: string, fileName: string) =>
  ({
    sourceThreadId: "thread",
    sourceItemId: id,
    item: { id, type: "file_change", status: "running", fileName },
  }) as never;

const changed = (path: string) => ({ path, kind: "modified", additions: 2, deletions: 1 });

it("lists recorded edits outside Git beside snapshot files without repeating either", () => {
  const result = deriveTurnChangedFiles({
    workspaceRoot: "/work/project",
    summary: {
      files: [changed("README.md")],
      repositories: [
        {
          name: "nested",
          cwd: "/work/project/nested",
          relativePath: "nested",
          files: [changed("README.md")],
          baselineMissing: false,
        },
        {
          name: "sibling",
          cwd: "/work/sibling",
          relativePath: "../sibling",
          files: [changed("a.ts")],
          baselineMissing: false,
        },
        {
          name: "cloned",
          cwd: "/work/project/cloned",
          relativePath: "cloned",
          files: [],
          baselineMissing: true,
        },
      ],
    } as never,
    edits: [
      edit("1", "/work/project/README.md"),
      edit("2", "nested/README.md"),
      edit("3", "/work/README.md"),
      edit("4", "/work/README.md"),
      edit("5", "/work/project/cloned/b.ts"),
    ],
  });
  expect(
    result.files.map((file) => [file.path, file.turnDiffPath, file.edits.map((e) => e.itemId)]),
  ).toEqual([
    ["nested/README.md", "nested/README.md", ["2"]],
    ["/work/sibling/a.ts", "../sibling/a.ts", []],
    ["README.md", "README.md", ["1"]],
    ["/work/README.md", undefined, ["3", "4"]],
    ["cloned/b.ts", undefined, ["5"]],
  ]);
  expect(result).toMatchObject({
    count: 5,
    additions: 6,
    deletions: 3,
    withoutBaseline: ["cloned"],
  });
});

it("matches edits when the thread's folder sits below the Git root", () => {
  const result = deriveTurnChangedFiles({
    workspaceRoot: "/repo/app",
    summary: { files: [changed("app/a.ts")] },
    edits: [edit("1", "/repo/app/a.ts")],
  });
  expect(result.count).toBe(1);
  expect(result.files).toHaveLength(1);
});
