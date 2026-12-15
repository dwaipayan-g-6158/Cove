// A WHERE-clause evaluator for the in-memory Store. It understands exactly the clauses the app emits
// (see the design doc) and throws on anything else, so a query real ZCQL would treat differently
// fails a test instead of quietly returning a guess.
//
//   expr := and (OR and)*           and  := atom (AND atom)*
//   atom := "(" expr ")" | column pred
//   pred := "=" literal | IN list | NOT IN list | IS NULL | IS NOT NULL
//   list := "(" literal ("," literal)* ")"      literal := 'text' | number | null

export class UnsupportedZcqlError extends Error {
  constructor(reason: string, where: string) {
    super("ZCQL not supported by the in-memory Store: " + reason + " in: " + where);
    this.name = "UnsupportedZcqlError";
  }
}

type Token =
  | { t: "str"; v: string }
  | { t: "num"; v: string }
  | { t: "word"; v: string }
  | { t: "punct"; v: "(" | ")" | "," | "=" };

type Lit = string | null;
type Row = Record<string, unknown>;
type Pred = (row: Row) => boolean;

const KEYWORDS = new Set(["AND", "OR", "IN", "NOT", "IS", "NULL"]);

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === "'") {
      // The inverse of q() in zcql.ts: '' is a quote, \\ is a backslash.
      let s = "";
      i++;
      for (;;) {
        if (i >= src.length) throw new UnsupportedZcqlError("unterminated string", src);
        const d = src[i]!;
        if (d === "'") {
          if (src[i + 1] === "'") {
            s += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        if (d === "\\") {
          if (src[i + 1] !== "\\") throw new UnsupportedZcqlError("unknown escape", src);
          s += "\\";
          i += 2;
          continue;
        }
        s += d;
        i++;
      }
      out.push({ t: "str", v: s });
    } else if (/[0-9]/.test(c) || (c === "-" && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^-?\d+(\.\d+)?/.exec(src.slice(i))!;
      out.push({ t: "num", v: m[0] });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: "word", v: m[0] });
      i += m[0].length;
    } else if (c === "(" || c === ")" || c === "," || c === "=") {
      out.push({ t: "punct", v: c });
      i++;
    } else {
      throw new UnsupportedZcqlError("unexpected " + JSON.stringify(c), src);
    }
  }
  return out;
}

const text = (v: unknown) => String(v);
const isNil = (v: unknown) => v === null || v === undefined;

/** Compile a WHERE clause to a row predicate. Throws UnsupportedZcqlError for syntax outside the grammar. */
export function compileWhere(where: string): Pred {
  const toks = tokenize(where);
  let pos = 0;
  const fail = (reason: string): never => {
    throw new UnsupportedZcqlError(reason, where);
  };
  const peek = () => toks[pos];
  const isWord = (tok: Token | undefined, w: string) => tok?.t === "word" && tok.v.toUpperCase() === w;
  const isPunct = (tok: Token | undefined, p: string) => tok?.t === "punct" && tok.v === p;
  const eatWord = (w: string) => (isWord(peek(), w) ? (pos++, true) : false);
  const expectWord = (w: string) => {
    if (!eatWord(w)) fail("expected " + w);
  };
  const expectPunct = (p: string) => {
    if (!isPunct(peek(), p)) fail("expected " + p);
    pos++;
  };

  function literal(): Lit {
    const tok = toks[pos++];
    if (tok?.t === "str" || tok?.t === "num") return tok.v;
    if (isWord(tok, "NULL")) return null;
    return fail("expected a value");
  }

  let listHadNull = false;
  function list(): Set<string> {
    expectPunct("(");
    const vals = new Set<string>();
    listHadNull = false;
    for (;;) {
      const v = literal();
      if (v !== null) vals.add(v);
      else listHadNull = true; // IN ignores it, so (null) matches nothing; NOT IN refuses it (see below)
      if (isPunct(peek(), ",")) {
        pos++;
        continue;
      }
      break;
    }
    expectPunct(")");
    return vals;
  }

  function atom(): Pred {
    if (isPunct(peek(), "(")) {
      pos++;
      const inner = expr();
      expectPunct(")");
      return inner;
    }
    const tok = toks[pos++];
    if (tok?.t !== "word" || KEYWORDS.has(tok.v.toUpperCase())) return fail("expected a column name");
    const col = tok.v;
    if (isPunct(peek(), "=")) {
      pos++;
      const v = literal();
      if (v === null) return fail("= null (use IS NULL)");
      return (row) => !isNil(row[col]) && text(row[col]) === v;
    }
    if (eatWord("IN")) {
      const vals = list();
      return (row) => !isNil(row[col]) && vals.has(text(row[col]));
    }
    if (eatWord("NOT")) {
      expectWord("IN");
      const vals = list();
      // SQL gives no row for NOT IN (..., null); treating the null as absent would match every row instead.
      if (listHadNull) return fail("NOT IN with null in the list");
      return (row) => !isNil(row[col]) && !vals.has(text(row[col]));
    }
    if (eatWord("IS")) {
      const negate = eatWord("NOT");
      expectWord("NULL");
      return (row) => isNil(row[col]) !== negate;
    }
    return fail("expected =, IN, NOT IN or IS [NOT] NULL after " + col);
  }

  function and(): Pred {
    const parts = [atom()];
    while (eatWord("AND")) parts.push(atom());
    return (row) => parts.every((p) => p(row));
  }

  function expr(): Pred {
    const parts = [and()];
    while (eatWord("OR")) parts.push(and());
    return (row) => parts.some((p) => p(row));
  }

  const pred = expr();
  if (pos < toks.length) fail("unexpected " + JSON.stringify(toks[pos]!.v));
  return pred;
}
