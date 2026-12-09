export type DiffPiece = {
  type: "same" | "add" | "del";
  text: string;
};

export function diffPieces(before: string, after: string): DiffPiece[] {
  if (before === after) return before ? [{ type: "same", text: before }] : [];
  if (before.length <= 800 && after.length <= 800) return charDiff(before, after);
  return lineDiff(before, after);
}

function charDiff(before: string, after: string): DiffPiece[] {
  return merge(sequenceDiff([...before], [...after]));
}

function lineDiff(before: string, after: string): DiffPiece[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const ops = sequenceDiff(a, b);
  const pieces: DiffPiece[] = [];
  for (let index = 0; index < ops.length; ) {
    if (ops[index].type === "same") {
      const block = [ops[index].value];
      index += 1;
      while (index < ops.length && ops[index].type === "same") {
        block.push(ops[index].value);
        index += 1;
      }
      push(pieces, "same", joinLines(block, index < ops.length || before.endsWith("\n") || after.endsWith("\n")));
      continue;
    }
    const deleted: string[] = [];
    const added: string[] = [];
    while (index < ops.length && ops[index].type === "del") {
      deleted.push(ops[index].value);
      index += 1;
    }
    while (index < ops.length && ops[index].type === "add") {
      added.push(ops[index].value);
      index += 1;
    }
    const trail = index < ops.length;
    if (deleted.length === 1 && added.length === 1 && deleted[0].length <= 400 && added[0].length <= 400) {
      for (const piece of charDiff(deleted[0], added[0])) push(pieces, piece.type, piece.text);
      if (trail) push(pieces, "same", "\n");
      continue;
    }
    if (deleted.length) push(pieces, "del", joinLines(deleted, trail || added.length > 0));
    if (added.length) push(pieces, "add", joinLines(added, trail));
  }
  return pieces.filter((piece) => piece.text);
}

function joinLines(lines: string[], trailingBreak: boolean): string {
  return lines.join("\n") + (trailingBreak ? "\n" : "");
}

function sequenceDiff(before: string[], after: string[]): Array<{ type: "same" | "del" | "add"; value: string }> {
  const n = before.length;
  const m = after.length;
  if (n * m > 700000) {
    return [
      ...before.map((value) => ({ type: "del" as const, value })),
      ...after.map((value) => ({ type: "add" as const, value })),
    ];
  }
  const next: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      next[i][j] = before[i] === after[j] ? next[i + 1][j + 1] + 1 : Math.max(next[i + 1][j], next[i][j + 1]);
    }
  }
  const ops: Array<{ type: "same" | "del" | "add"; value: string }> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({ type: "same", value: before[i] });
      i += 1;
      j += 1;
    } else if (next[i + 1][j] >= next[i][j + 1]) {
      ops.push({ type: "del", value: before[i] });
      i += 1;
    } else {
      ops.push({ type: "add", value: after[j] });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ type: "del", value: before[i] });
    i += 1;
  }
  while (j < m) {
    ops.push({ type: "add", value: after[j] });
    j += 1;
  }
  return ops;
}

function merge(ops: Array<{ type: "same" | "del" | "add"; value: string }>): DiffPiece[] {
  const pieces: DiffPiece[] = [];
  for (const op of ops) push(pieces, op.type, op.value);
  return pieces;
}

function push(pieces: DiffPiece[], type: DiffPiece["type"], text: string) {
  if (!text) return;
  const last = pieces[pieces.length - 1];
  if (last && last.type === type) last.text += text;
  else pieces.push({ type, text });
}
